import { expect, test } from "@playwright/test";
import { randomBytes, randomUUID, createHash } from "node:crypto";
import { hash } from "bcryptjs";
import { Client } from "pg";

test("pending owner verifies an expiring single-use link and signs into their own workspace", async ({ page, baseURL }) => {
  test.setTimeout(90_000);
  const url = new URL(process.env.DATABASE_URL ?? "");
  if (!["127.0.0.1", "localhost"].includes(url.hostname) ||
      !url.pathname.startsWith("/akilli_bakkal_acceptance_test_"))
    throw new Error("Verification fixture requires an isolated local database");
  url.searchParams.delete("schema");
  const db = new Client({ connectionString: url.toString() });
  const storeId = randomUUID(), userId = randomUUID(), email = randomUUID() + "@registration.invalid";
  const storeName = "Verification " + storeId, password = randomUUID() + "Aa1!";
  const token = randomBytes(32).toString("hex"), expiredToken = randomBytes(32).toString("hex");
  const digest = (value: string) => createHash("sha256").update(value).digest("hex");
  await db.connect();
  try {
    await db.query('INSERT INTO "Store" (id, name, "updatedAt") VALUES ($1,$2,NOW())', [storeId, storeName]);
    await db.query('INSERT INTO "User" (id,name,email,"passwordHash",role,"storeId","emailVerified","updatedAt") VALUES ($1,$2,$3,$4,\'OWNER\',$5,FALSE,NOW())', [userId, "Verification owner", email, await hash(password, 10), storeId]);
    await db.query('INSERT INTO "EmailVerificationToken" (id,token,"userId","expiresAt") VALUES ($1,$2,$3,NOW()+interval \'1 hour\'),($4,$5,$3,NOW()-interval \'1 hour\')', [randomUUID(), digest(token), userId, randomUUID(), digest(expiredToken)]);
    await page.goto("/login");
    await page.getByLabel("E-posta adresi").fill(email);
    await page.getByLabel("Parola").fill(password);
    await page.getByRole("button", { name: "Giriş yap" }).click();
    await expect(page.getByRole("main").getByRole("alert")).toContainText("doğrulanmamış");
    await page.goto("/verify-email#token=" + expiredToken);
    await page.getByLabel("Parola", { exact: true }).fill(password);
    await page.getByRole("button", { name: "E-postayı doğrula" }).click();
    await expect(page.getByRole("main").getByRole("alert")).toContainText("Bağlantı geçersiz veya süresi dolmuş ya da parola hatalı.");
    await page.goto("/login");
    await page.goto("/verify-email#token=" + token);
    // Opening (including email scanners) never activates an account.
    await expect.poll(() => new URL(page.url()).hash).toBe("");
    expect((await db.query('SELECT "emailVerified" FROM "User" WHERE id=$1', [userId])).rows).toEqual([{ emailVerified: false }]);
    await page.getByLabel("Parola", { exact: true }).fill(password);
    await page.getByRole("button", { name: "E-postayı doğrula" }).click();
    await expect(page.getByText("E-posta adresiniz doğrulandı.", { exact: false })).toBeVisible();
    expect((await db.query('SELECT "emailVerified", "authVersion" FROM "User" WHERE id=$1', [userId])).rows).toEqual([{ emailVerified: true, authVersion: 1 }]);
    expect((await db.query('SELECT id FROM "EmailVerificationToken" WHERE token=$1', [digest(token)])).rows).toHaveLength(0);

    await page.getByRole("link", { name: "Giriş yap", exact: true }).click();
    await page.getByLabel("E-posta adresi").fill(email);
    await page.getByLabel("Parola").fill(password);
    await page.getByRole("button", { name: "Giriş yap" }).click();
    await expect(page).toHaveURL(new URL("/", baseURL).toString());
    await expect(page.getByRole("link", { name: "Kurulum adımlarını aç" })).toHaveAttribute("href", "/subscription#owner-onboarding-title");
    // Session is tied to this actual store, not a test cookie.
    const response = await page.request.get("/api/auth/session");
    expect(await response.json()).toMatchObject({ user: { id: userId, storeId, role: "OWNER" } });
    await page.goto("/verify-email#token=" + token);
    await page.getByLabel("Parola", { exact: true }).fill(password);
    await page.getByRole("button", { name: "E-postayı doğrula" }).click();
    await expect(page.getByRole("main").getByRole("alert")).toContainText("Bağlantı geçersiz veya süresi dolmuş ya da parola hatalı.");
  } finally {
    await db.end();
  }
});
