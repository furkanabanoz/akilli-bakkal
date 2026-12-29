// Run only from a trusted interactive operator terminal. No web bootstrap endpoint.
import { createHash, randomUUID } from "node:crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client";
import {
  PLATFORM_IDENTITY_ISSUER, createTotpSecret, encryptTotpSecret, hashAdminPassword, mfaKeyFromEnv,
  normalizedAdminSubject, validAdminPassword, verifyProvisioningCode,
} from "../src/lib/saas/admin-auth-crypto";

async function main(): Promise<void> {
  // Avoid CI, redirected file or chat-agent secret exposure.
  if (!process.stdin.isTTY || !process.stdout.isTTY) throw new Error("Use a private interactive terminal.");
  const operation = process.argv[2];
  if (operation === "generate-totp-secret") {
    // The secret appears only on the explicit operator's terminal, not in application or CI logs.
    process.stdout.write(`Add this secret in your authenticator app (time based, SHA1, six digits, 30 seconds):\n${createTotpSecret()}\n`);
    return;
  }
  if (operation !== "create" && operation !== "rotate" && operation !== "disable") throw new Error("Use create, rotate, disable, or generate-totp-secret.");
  const subject = normalizedAdminSubject(process.env.SAAS_PLATFORM_ADMIN_SUBJECT);
  if (!subject || process.env.SAAS_PLATFORM_PROVISION_CONFIRM !== `${operation}:${subject}`) throw new Error("Explicit provisioning confirmation is missing or incorrect.");
  const connectionString = process.env.SAAS_PLATFORM_PROVISION_DATABASE_URL;
  if (!connectionString) throw new Error("Set the dedicated provisioning database URL explicitly.");
  // Never pick up the app's DATABASE_URL or DIRECT_URL implicitly.
  const parsed = new URL(connectionString);
  if (!["postgres:", "postgresql:"].includes(parsed.protocol) || !parsed.hostname || !parsed.pathname.slice(1)) throw new Error("Invalid provisioning database target.");
  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString }) });
  try {
    let credentialData: { passwordHash: string; totpSecretCiphertext: string; lastTotpStep: bigint } | null = null;
    if (operation !== "disable") {
      const password = process.env.SAAS_PLATFORM_ADMIN_PASSWORD;
      const secret = process.env.SAAS_PLATFORM_ADMIN_TOTP_SECRET;
      const code = process.env.SAAS_PLATFORM_ADMIN_TOTP_CODE;
      const key = mfaKeyFromEnv(process.env.SAAS_PLATFORM_MFA_KEY);
      if (!validAdminPassword(password) || !secret || !code || !key) throw new Error("Strong password, authenticator enrollment, fresh code and valid MFA encryption key are required.");
      const lastTotpStep = verifyProvisioningCode(secret, code, new Date());
      if (lastTotpStep === null) throw new Error("Authenticator enrollment could not be verified.");
      credentialData = { passwordHash: await hashAdminPassword(password), totpSecretCiphertext: encryptTotpSecret(secret, subject, key), lastTotpStep };
    }
    await prisma.$transaction(async (tx) => {
      const existing = await tx.saasPlatformAdmin.findUnique({ where: { identityIssuer_identitySubject: { identityIssuer: PLATFORM_IDENTITY_ISSUER, identitySubject: subject } }, select: { id: true } });
      let adminId: string;
      if (operation === "create") {
        if (existing || !credentialData) throw new Error("This administrator already exists; explicitly rotate instead.");
        const account = await tx.saasPlatformAdmin.create({ data: { identityIssuer: PLATFORM_IDENTITY_ISSUER, identitySubject: subject, active: true, ...credentialData }, select: { id: true } });
        adminId = account.id;
      } else {
        if (!existing) throw new Error("Administrator does not exist.");
        adminId = existing.id;
        await tx.saasPlatformAdmin.update({ where: { id: adminId }, data: operation === "disable" ? { active: false } : { ...credentialData!, active: true } });
        await tx.saasPlatformSession.deleteMany({ where: { adminId } });
      }
      const action = `PLATFORM_ADMIN_CLI_${operation.toUpperCase()}`;
      // CLI operator is not a web principal; actorId identifies the managed admin/local security identity.
      await tx.saasPlatformAudit.create({ data: { actorId: adminId, action, targetType: "PLATFORM_ADMIN", targetId: adminId, requestId: randomUUID(), requestHash: createHash("sha256").update(`${action}:${adminId}`).digest("hex") } });
    });
    process.stdout.write("Platform administrator operation completed. No secrets logged. Use a fresh authenticator code at login.\n");
  } finally {
    await prisma.$disconnect();
  }
}

main().catch(() => {
  // Never print Prisma arguments, environment variables, secret-containing URLs, or cryptographic data.
  process.stderr.write("Platform administrator operation failed. Confirm the selected operation, target database, input and operator authorization. No sensitive details disclosed.\n");
  process.exitCode = 1;
});
