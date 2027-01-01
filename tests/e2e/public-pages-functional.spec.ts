import { expect, test as base, type Page } from "@playwright/test";

/**
 * Public-page browser coverage; no DB fixtures or successful registration/resend.
 * Real Server Actions below use only inputs rejected before DB/mail access.
 * Price-search evidence is MOCKED at the same-origin API boundary: it does not
 * exercise provider credentials, quota, sanitization, availability or real prices.
 * No valid/expired/consumed verification-token or mail-delivery acceptance claim.
 */
const test = base.extend<{ publicSafety: void }>({
  publicSafety: [async ({ context, baseURL }, use) => {
    if (!baseURL) throw new Error("Public-page tests require a local baseURL.");
    const origin = new URL(baseURL);
    if (origin.protocol !== "http:" ||
      !["localhost", "127.0.0.1", "::1"].includes(origin.hostname.replace(/^\[|\]$/g, ""))) {
      throw new Error("Public-page tests must not target production.");
    }
    const blocked: string[] = [];
    await context.route("**/*", async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.origin !== origin.origin) {
        await route.abort("blockedbyclient");
        return;
      }
      // Specific tests fulfill this endpoint before this fallback can run.
      if (url.pathname === "/api/nekaca/search") {
        blocked.push("Unmocked price lookup");
        await route.abort("blockedbyclient");
        return;
      }
      if (!["GET", "HEAD"].includes(request.method())) {
        let safe = false;
        if (request.method() === "POST" && request.headers()["next-action"]) {
          try {
            const args: unknown = request.postDataJSON();
            const value: unknown = Array.isArray(args) && args.length === 1 ? args[0] : null;
            if (url.pathname === "/verify-email") {
              safe = typeof value === "string" && !/^[a-f0-9]{64}$/.test(value);
            } else if (url.pathname === "/register" || url.pathname === "/verify-email/resend") {
              // Only malformed resend addresses or trim-invalid store names.
              safe = typeof value === "string"
                ? !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim())
                : value !== null && typeof value === "object" && "storeName" in value &&
                  typeof value.storeName === "string" && value.storeName.trim().length < 2;
            }
          } catch { /* Fail closed if the action transport changes. */ }
        }
        if (!safe) {
          blocked.push(`${request.method()} ${url.pathname}`);
          await route.abort("blockedbyclient");
          return;
        }
      }
      await route.continue();
    });
    await use();
    expect(blocked, "No unsafe writes or unmocked provider requests").toEqual([]);
  }, { auto: true }],
});

test.use({ serviceWorkers: "block", storageState: { cookies: [], origins: [] } });

// Next's route announcer and development chrome live outside the page's main.
// Scope live-region assertions to application content, including absence checks.
const publicMain = (page: Page) => page.getByRole("main");

async function fillRegistration(page: Page) {
  await page.getByLabel("Mağaza adı").fill("Sentetik E2E Mağazası");
  await page.getByLabel("Ad soyad").fill("Sentetik Kullanıcı");
  await page.getByLabel("E-posta", { exact: true }).fill("public-pages@example.invalid");
  await page.getByLabel("Parola", { exact: true }).fill("Synthetic-only-123!");
  await page.getByLabel("Parolayı tekrar yazın", { exact: true }).fill("Synthetic-only-123!");
}

test("offline: reconnect navigates to the public introduction via root", async ({ page }) => {
  await page.goto("/offline");
  await expect(page.getByRole("heading", { name: "Bağlantı kesildi" })).toBeVisible();
  await expect(page.getByRole("img", { name: "Akıllı Bakkal" })).toBeVisible();
  await expect(page.getByText("İnternet bağlantınızı kontrol edin.", { exact: false })).toBeVisible();
  const rootRequest = page.waitForRequest(request =>
    request.isNavigationRequest() && new URL(request.url()).pathname === "/");
  await page.getByRole("button", { name: "Tekrar bağlan" }).click();
  await rootRequest;
  await expect(page).toHaveURL(/\/tanitim$/);
  await expect(page.getByRole("heading", { name: /Mağazanız/i })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Ana gezinme" }).getByRole("link", { name: "Giriş yap" })).toHaveAttribute("href", "/login");
});

test("register: native required, minimum-length and email validation prevent submission", async ({ page }) => {
  let posts = 0;
  page.on("request", request => { if (request.method() === "POST") posts++; });
  await page.goto("/register");
  await expect(page.getByRole("heading", { name: "İşletme hesabı oluştur" })).toBeVisible();
  const submit = page.getByRole("button", { name: "Hesap oluştur", exact: true });
  await expect(page.locator("form")).toHaveAttribute("method", "post");
  await expect(submit).toBeEnabled();
  await expect(page.getByRole("link", { name: "Doğrulama e-postasını yeniden iste" })).toHaveAttribute("href", "/verify-email/resend");
  for (const label of ["Mağaza adı", "Ad soyad", "E-posta", "Parola"]) {
    await expect(page.getByLabel(label, { exact: true })).toHaveAttribute("required", "");
  }
  await submit.click();
  expect(await page.getByLabel("Mağaza adı").evaluate(input => (input as HTMLInputElement).validity.valueMissing)).toBe(true);

  for (const [label, value, flag] of [
    ["Mağaza adı", "A", "tooShort"],
    ["Ad soyad", "A", "tooShort"],
    ["E-posta", "not-an-email", "typeMismatch"],
    ["Parola", "short", "tooShort"],
  ] as const) {
    await fillRegistration(page);
    const field = page.getByLabel(label, { exact: true });
    await field.fill(value);
    await submit.click();
    expect(await field.evaluate((input, key) => (input as HTMLInputElement).validity[key], flag)).toBe(true);
    await expect(page).toHaveURL(/\/register$/);
    await expect(publicMain(page).getByRole("alert")).toHaveCount(0);
  }
  expect(posts).toBe(0);
  await expect(page.getByLabel("Mağaza adı")).toHaveAttribute("maxlength", "120");
  await expect(page.getByLabel("Ad soyad")).toHaveAttribute("maxlength", "100");
  await expect(page.getByLabel("E-posta", { exact: true })).toHaveAttribute("maxlength", "254");
  await expect(page.getByLabel("Parola", { exact: true })).toHaveAttribute("maxlength", "128");
  await expect(page.getByLabel("Parola", { exact: true })).toHaveAttribute("type", "password");
});

test("register: server validation, password confirmation and resend recovery", async ({ page }) => {
  await page.goto("/register");
  await fillRegistration(page);
  // Two spaces pass HTML minLength, but the server rejects the trimmed name
  // before rate limiting, database access, token creation or email delivery.
  await page.getByLabel("Mağaza adı").fill("  ");
  await page.getByRole("button", { name: "Hesap oluştur", exact: true }).click();
  await expect(publicMain(page).getByRole("alert")).toHaveText("Bilgileri kontrol edin. Parola 10-128 karakter olmalıdır.");
  await expect(page.getByRole("button", { name: "Hesap oluştur", exact: true })).toBeEnabled();
  await expect(publicMain(page).getByRole("status")).toHaveCount(0);

  await fillRegistration(page);
  await page.getByLabel("Parolayı tekrar yazın").fill("Different-only-123!");
  await page.getByRole("button", { name: "Hesap oluştur", exact: true }).click();
  await expect(publicMain(page).getByRole("alert")).toHaveText("Parolalar eşleşmiyor.");
  await page.getByRole("link", { name: "Doğrulama e-postasını yeniden iste" }).click();
  await expect(page).toHaveURL(/\/verify-email\/resend$/);
  const resend = page.getByRole("button", { name: "Bağlantı iste" });
  await expect(resend).toBeEnabled();
  const email = page.getByLabel("E-posta adresi");
  await email.fill("not-an-email");
  await resend.click();
  expect(await email.evaluate((input: HTMLInputElement) => input.validity.typeMismatch)).toBe(true);
  await expect(publicMain(page).getByRole("alert")).toHaveCount(0);
  await page.getByRole("link", { name: "Giriş yap", exact: true }).click();
  await expect(page).toHaveURL(/\/login$/);
});

for (const [description, suffix] of [
  ["missing token", ""],
  ["malformed fragment token", "#token=not-a-valid-token"],
  ["legacy query token is not accepted", "?token=not-a-valid-token"],
] as const) {
  test(`verify-email: ${description}, retry and request-new-link navigation`, async ({ page }) => {
    const posts: string[] = [];
    page.on("request", request => {
      if (request.method() === "POST") posts.push(request.postData() ?? "");
    });
    await page.goto(`/verify-email${suffix}`);
    await expect(page.getByRole("heading", { name: "E-posta doğrulama", exact: true })).toBeVisible();
    await expect.poll(() => new URL(page.url()).hash).toBe("");
    expect(posts, "Opening a verification link must not auto-submit").toEqual([]);
    const verify = page.getByRole("button", { name: "E-postayı doğrula", exact: true });
    await page.getByLabel("Parola", { exact: true }).fill("Synthetic-only-123!");
    for (let attempt = 0; attempt < 2; attempt++) {
      await verify.click();
      await expect(publicMain(page).getByRole("alert")).toContainText("Doğrulama bağlantısı eksik veya geçersiz.");
      await expect(verify).toBeEnabled();
    }
    expect(posts).toHaveLength(0);
    await expect(page.getByRole("link", { name: "Giriş yap", exact: true })).toHaveCount(0);
    await page.getByRole("link", { name: "Yeni bağlantı iste" }).click();
    await expect(page).toHaveURL(/\/verify-email\/resend$/);
    await expect(page.getByRole("heading", { name: "Doğrulama bağlantısını yeniden iste" })).toBeVisible();
  });
}

test("public home: introduction, help and mobile navigation", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveURL(/\/tanitim$/);
  const header = page.getByRole("navigation", { name: "Ana gezinme" });
  await expect(header.getByRole("link", { name: "Hesap oluştur" })).toHaveAttribute("href", "/register");
  for (const width of [320, 390, 768, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  }
  await header.getByRole("link", { name: "Yardım" }).click();
  await expect(page.getByRole("heading", { name: "Başlangıç ve hesap yardımı" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "İlk mağaza kurulumu" })).toBeVisible();
  await page.getByText("Kayıt oldum ama e-posta gelmedi. Ne yapmalıyım?", { exact: true }).click();
  await expect(page.getByRole("link", { name: "Bağlantıyı yeniden iste", exact: true })).toBeVisible();
});

test("price search [MOCKED API]: input guard, Enter submission, loading and result controls", async ({ page }, testInfo) => {
  testInfo.annotations.push({ type: "mocked-evidence", description: "Same-origin price API fulfilled in Playwright; no provider call." });
  let release!: () => void;
  const held = new Promise<void>(resolve => { release = resolve; });
  const queries: string[] = [];
  await page.route("**/api/nekaca/search?*", async route => {
    queries.push(new URL(route.request().url()).searchParams.get("q") ?? "");
    await held;
    await route.fulfill({ json: { items: [{
      id: "synthetic-price-1", name: "Sentetik Süt 1 L", brand: "E2E Marka",
      url: "https://www.nekaca.com/synthetic-e2e-product",
      price: { min: 1234.5, currency: "TRY", offer_count: 3, checked_at: "2026-01-02T09:00:00Z" },
    }] } });
  });
  try {
    await page.goto("/urun-ara");
    await expect(page.getByRole("heading", { name: "Ürün fiyatlarını karşılaştır" })).toBeVisible();
    const query = page.getByRole("searchbox", { name: "Ürün adı veya barkod" });
    const search = page.getByRole("button", { name: "Fiyat ara", exact: true });
    await expect(search).toBeDisabled();
    for (const value of ["s", "  "]) {
      await query.fill(value);
      await expect(search).toBeDisabled();
      await query.press("Enter");
    }
    expect(queries).toEqual([]);
    await query.fill("süt & çay");
    await query.press("Enter");
    await expect(page.getByRole("button", { name: "Aranıyor…", exact: true })).toBeDisabled();
    await expect.poll(() => queries).toEqual(["süt & çay"]);
    await query.press("Enter");
    release();
    const card = page.getByRole("article");
    await expect(card).toHaveCount(1);
    await expect(card.getByRole("heading", { name: "Sentetik Süt 1 L" })).toBeVisible();
    await expect(card.getByText("Marka: E2E Marka", { exact: true })).toBeVisible();
    await expect(card.getByRole("heading", { name: "En düşük fiyat: 1.234,5 TRY" })).toBeVisible();
    await expect(card.getByText("Teklif sayısı: 3", { exact: true })).toBeVisible();
    await expect(card.getByText(/^Son kontrol:/)).toContainText("02.01.2026 12:00:00");
    await expect(publicMain(page).getByRole("status")).toHaveText("süt & çay · 1 sonuç");
    await expect(search).toBeEnabled();
    const productLink = card.getByRole("link", { name: "Nekaça'da fiyatları incele" });
    await expect(productLink).toHaveAttribute("href", "https://www.nekaca.com/synthetic-e2e-product");
    await expect(productLink).toHaveAttribute("target", "_blank");
    await expect(productLink).toHaveAttribute("rel", "noreferrer");
    await expect(card.getByRole("link", { name: "Nekaça", exact: true })).toHaveAttribute("href", "https://www.nekaca.com");
    await expect(card.getByText("Fiyatlar mağazalar tarafından değiştirilebilir.")).toBeVisible();
    // External links are inspected, never followed.
    expect(queries).toEqual(["süt & çay"]);
  } finally {
    release();
  }
});

test("price search [MOCKED API]: stale results clear, empty/error states and retry recover", async ({ page }, testInfo) => {
  testInfo.annotations.push({ type: "mocked-evidence", description: "Synthetic result, empty response, HTTP errors and aborted request; no provider call." });
  const queries: string[] = [];
  await page.route("**/api/nekaca/search?*", async route => {
    const query = new URL(route.request().url()).searchParams.get("q") ?? "";
    queries.push(query);
    if (query === "bağlantı") return route.abort("failed");
    if (query === "hata") return route.fulfill({ status: 502, json: { error: "Sentetik sağlayıcı hatası." } });
    if (query === "varsayılan") return route.fulfill({ status: 500, json: {} });
    return route.fulfill({ json: { items: query === "sonuç" ? [{
      id: "synthetic-2", name: "Sentetik Sonuç", brand: "E2E",
      url: "https://www.nekaca.com/synthetic-2",
      price: { min: 10, currency: "TRY", offer_count: 1, checked_at: "2026-01-02T09:00:00Z" },
    }] : [] } });
  });
  await page.goto("/urun-ara");
  const query = page.getByRole("searchbox", { name: "Ürün adı veya barkod" });
  const search = page.getByRole("button", { name: "Fiyat ara", exact: true });
  for (const value of ["sonuç", "boş", "hata", "varsayılan", "bağlantı", "sonuç"]) {
    await query.fill(value);
    await search.click();
    if (value === "sonuç") {
      await expect(publicMain(page).getByRole("status")).toHaveText("sonuç · 1 sonuç");
      await expect(page.getByRole("article")).toHaveCount(1);
      await expect(publicMain(page).getByRole("alert")).toHaveCount(0);
    } else {
      await expect(page.getByRole("article")).toHaveCount(0);
      if (value === "boş") {
        await expect(publicMain(page).getByRole("status")).toHaveText("boş için sonuç bulunamadı.");
        await expect(publicMain(page).getByRole("alert")).toHaveCount(0);
      } else {
        await expect(publicMain(page).getByRole("status")).toBeEmpty();
        const alert = publicMain(page).getByRole("alert");
        if (value === "hata") await expect(alert).toHaveText("Sentetik sağlayıcı hatası.");
        else if (value === "varsayılan") await expect(alert).toHaveText("Arama başarısız.");
        else await expect(alert).toHaveText(/.+/); // Browser-localized fetch failure.
      }
    }
    await expect(search).toBeEnabled();
  }
  expect(queries).toEqual(["sonuç", "boş", "hata", "varsayılan", "bağlantı", "sonuç"]);
});

test("invite activation requires a fragment before asking for credentials", async ({ page }) => {
  let posts = 0;
  page.on("request", request => { if (request.method() === "POST") posts++; });
  for (const suffix of ["", "#token=malformed", "?token=malformed"]) {
    await page.goto("/davet" + suffix);
    await expect(page.getByRole("heading", { name: "İşletme davetini etkinleştir" })).toBeVisible();
    await expect(publicMain(page).getByRole("status")).toContainText("Davet bağlantısı eksik veya geçersiz.");
    await expect(page.getByTestId("activate-owner-invitation")).toHaveCount(0);
    await expect(page.locator("input[type=password]")).toHaveCount(0);
    await expect.poll(() => new URL(page.url()).hash).toBe("");
    await expect(page.getByRole("link", { name: "Kayıt ve davet seçenekleri" })).toHaveAttribute("href", "/register");
  }
  // Syntactically valid but synthetic token: do not submit. A reload must not restore it.
  await page.goto("/davet#token=" + "a".repeat(64));
  await expect(page.getByTestId("activate-owner-invitation")).toBeVisible();
  await expect.poll(() => new URL(page.url()).hash).toBe("");
  await page.reload();
  await expect(publicMain(page).getByRole("status")).toContainText("Davet bağlantısı eksik veya geçersiz.");
  await expect(page.getByTestId("activate-owner-invitation")).toHaveCount(0);
  expect(posts).toBe(0);
});

test("guest demo: local-only sale, stock, payment, search and reset", async ({ page }) => {
  await page.goto("/tanitim");
  await page.getByRole("link", { name: "Misafir olarak dene" }).click();
  await expect(page).toHaveURL(/\/demo$/);
  await expect(page.getByRole("heading", { name: "Satış noktasını deneyin" })).toBeVisible();
  for (const width of [320, 390, 768, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  }
  const demo = page.getByTestId("guest-demo");
  const search = demo.getByLabel("Ürün veya demo kodu ara");
  await search.fill("D001");
  await expect(demo.getByTestId("demo-product-D001")).toBeVisible();
  await expect(demo.getByTestId("demo-product-D002")).toHaveCount(0);
  await demo.getByRole("button", { name: "Süt 1 L sepete ekle" }).click();
  await demo.getByRole("button", { name: "Süt 1 L artır" }).click();
  await expect(demo.getByTestId("demo-cart-total")).toContainText("79,00");
  await expect(demo.getByTestId("demo-stock-D001")).toHaveText("Stok: 8");
  await demo.getByRole("radio", { name: "Kart" }).check();
  await demo.getByRole("button", { name: "Örnek satışı tamamla" }).click();
  await expect(demo.getByTestId("demo-stock-D001")).toHaveText("Stok: 6");
  await expect(demo.getByTestId("demo-card")).toContainText("79,00");
  await expect(demo.getByTestId("demo-sale-count")).toHaveText("1");
  await expect(demo.getByRole("button", { name: "Örnek satışı tamamla" })).toBeDisabled();
  await demo.getByRole("button", { name: "Demoyu sıfırla" }).click();
  await expect(search).toHaveValue("");
  await expect(demo.getByTestId("demo-stock-D001")).toHaveText("Stok: 8");
  await expect(demo.getByTestId("demo-sale-count")).toHaveText("0");
  await demo.getByRole("button", { name: "Süt 1 L sepete ekle" }).click();
  await demo.getByRole("button", { name: "Örnek satışı tamamla" }).click();
  await page.reload();
  await expect(demo.getByTestId("demo-sale-count")).toHaveText("0");
  await expect(demo.getByTestId("demo-stock-D001")).toHaveText("Stok: 8");
});
