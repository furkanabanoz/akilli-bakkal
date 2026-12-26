import { mkdir, realpath, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { hash } from "bcryptjs";
import { expect, test } from "@playwright/test";
import { Client } from "pg";

type SyntheticManifest = {
  version: 1;
  id: string;
  createdAt: string;
  kind: "manual" | "daily" | "weekly" | "monthly";
  bytes: number;
  sha256: string;
  plaintextSha256: string;
  encryption: "AES-256-GCM";
  archiveVerifiedAt: string;
  restoreVerifiedAt?: string;
};

const manifest = (id: string, createdAt: string, bytes: number, restoreVerifiedAt?: string): SyntheticManifest => ({
  version: 1,
  id,
  createdAt,
  kind: "manual",
  bytes,
  sha256: "a".repeat(64),
  plaintextSha256: "b".repeat(64),
  encryption: "AES-256-GCM",
  archiveVerifiedAt: createdAt,
  ...(restoreVerifiedAt ? { restoreVerifiedAt } : {}),
});

test("OWNER backup status shows only valid metadata and sanitized failures", async ({ page }) => {
  test.setTimeout(60_000);
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) throw new Error("DATABASE_URL is required.");

  const db = new Client({ connectionString: databaseUrl });
  const storeId = randomUUID();
  const ownerId = randomUUID();
  const email = `${ownerId}@integration.invalid`;
  const password = `${randomUUID()}Aa1!`;
  const temporaryDirectory = process.env.BACKUP_DIRECTORY;
  if (!temporaryDirectory) throw new Error("Harness BACKUP_DIRECTORY is required.");
  const temporaryRoot = await realpath(os.tmpdir());
  const parent = await realpath(path.dirname(temporaryDirectory));
  const parentRelative = path.relative(temporaryRoot, parent);
  if (!path.basename(parent).startsWith("ak-procurement-") || parentRelative.startsWith("..") || path.isAbsolute(parentRelative)
      || path.basename(temporaryDirectory) !== "backups") throw new Error("Only harness temporary backups are allowed.");
  await mkdir(temporaryDirectory);

  try {
    const resolvedDirectory = await realpath(temporaryDirectory);
    const relative = path.relative(temporaryRoot, resolvedDirectory);
    if (path.dirname(resolvedDirectory) !== parent || relative.startsWith("..") || path.isAbsolute(relative)) {
      throw new Error("BACKUP_DIRECTORY must stay under an ak-procurement-* directory in os.tmpdir().");
    }

    await db.connect();
    await db.query(
      'INSERT INTO "Store" (id, name, "updatedAt") VALUES ($1, $2, NOW())',
      [storeId, "Backup status E2E store"],
    );
    await db.query(
      'INSERT INTO "User" (id, name, email, "passwordHash", role, active, "emailVerified", "authVersion", "storeId", "updatedAt") VALUES ($1, $2, $3, $4, \'OWNER\', TRUE, TRUE, 0, $5, NOW())',
      [ownerId, "Backup status owner", email, await hash(password, 10), storeId],
    );

    await page.goto("/login");
    await page.getByLabel("E-posta adresi").fill(email);
    await page.getByLabel("Parola").fill(password);
    await page.locator('button[type="submit"]').click();
    await expect(page).toHaveURL(/\/$/);

    const main = page.locator('main[data-ui-page="finance"]');
    await page.goto("/accounting/backups");
    await expect(main.locator("dl dd")).toHaveText(["0", "0"]);
    await expect(main.getByText(/kay.*yedek bulunamad/i)).toBeVisible();

    const verifiedId = "2026-12-26T00-01-00-000Z-aabbccddeeff";
    const unverifiedId = "2026-12-26T00-02-00-000Z-bbccddeeff00";
    await writeFile(path.join(resolvedDirectory, `${verifiedId}.json`), JSON.stringify(
      manifest(verifiedId, "2026-12-26T00:01:00.000Z", 2 * 1024 * 1024, "2026-12-26T00:02:00.000Z"),
    ));
    await writeFile(path.join(resolvedDirectory, `${unverifiedId}.json`), JSON.stringify(
      manifest(unverifiedId, "2026-12-26T00:02:00.000Z", 3 * 1024 * 1024),
    ));
    await writeFile(path.join(resolvedDirectory, "2026-12-26T00-03-00-000Z-ccddeeff0011.json"), "{\"version\":1");
    await writeFile(path.join(resolvedDirectory, "2026-12-26T00-04-00-000Z-ddeeff001122.json"), "null");
    await writeFile(path.join(resolvedDirectory, "2026-12-26T00-05-00-000Z-eeff00112233.failure.json"), JSON.stringify({
      createdAt: "2026-12-26T00:05:00.000Z",
      code: "DROP_TABLE",
    }));

    await page.reload();
    await expect(main.locator("dl dd")).toHaveText(["2", "1"]);
    const rows = main.locator("table tbody tr");
    await expect(rows).toHaveCount(2);
    await expect(rows.nth(0)).toContainText(/manual[\s\S]*3\.00 MB/);
    await expect(rows.nth(0).locator("td").nth(4)).toHaveText(/Hen.*do/);
    await expect(rows.nth(1)).toContainText(/manual[\s\S]*2\.00 MB/);
    await expect(rows.nth(1).locator("td").nth(4)).not.toHaveText(/Hen.*do/);
    await expect(main.getByText("DROP_TABLE")).toHaveCount(0);
    await expect(main.getByText("BACKUP_FAILED")).toBeVisible();

    const backLink = main.locator('header a[href="/accounting"]');
    await expect(backLink).toHaveCount(1);
    await backLink.click();
    await expect(page).toHaveURL(/\/accounting$/);
  } finally {
    await db.end().catch(() => undefined);
    await rm(temporaryDirectory, { recursive: true, force: true });
  }
});
