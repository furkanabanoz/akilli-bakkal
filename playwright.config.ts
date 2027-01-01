import { defineConfig, devices } from "@playwright/test";

const databaseUrl = process.env.DATABASE_URL;

if (!databaseUrl || !process.env.AUTH_SECRET) {
  throw new Error("E2E tests require a test database URL and AUTH_SECRET.");
}

const parsedDatabaseUrl = new URL(databaseUrl);
const databaseName = decodeURIComponent(parsedDatabaseUrl.pathname.slice(1));
const loopbackHosts = new Set(["127.0.0.1", "localhost", "::1"]);

if (
  !["postgres:", "postgresql:"].includes(parsedDatabaseUrl.protocol) ||
  !loopbackHosts.has(parsedDatabaseUrl.hostname.replace(/^\[|\]$/g, "")) ||
  !databaseName.startsWith("akilli_bakkal_acceptance_test_")
) {
  throw new Error(
    "E2E tests only run against a local akilli_bakkal_acceptance_test database.",
  );
}

const baseURL = process.env.PLAYWRIGHT_BASE_URL ?? "http://127.0.0.1:3100";
const browserUrl = new URL(baseURL);
if (browserUrl.protocol !== "http:" || !loopbackHosts.has(browserUrl.hostname.replace(/^\[|\]$/g, ""))) {
  throw new Error("E2E tests only run against a local application server.");
}
const port = browserUrl.port || "3100";

export default defineConfig({
  testDir: "./tests/e2e",
  testIgnore: process.env.PERFORMANCE_BROWSER ? undefined : "**/performance-browser.spec.ts",
  fullyParallel: false,
  workers: 1,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: "list",
  use: {
    ...devices["Desktop Chrome"],
    baseURL,
    trace: "retain-on-failure",
  },
  webServer: {
    cwd: process.env.PROCUREMENT_TEST_APP,
    command: process.env.PROCUREMENT_TEST_APP
      ? `node ../../node_modules/next/dist/bin/next ${process.env.PERFORMANCE_BROWSER ? "start" : "dev"} --hostname 127.0.0.1 --port ${port}`
      : `pnpm run dev --hostname 127.0.0.1 --port ${port}`,
    url: `${baseURL}/login`,
    reuseExistingServer: false,
    timeout: 120_000,
    env: {
      DATABASE_URL: databaseUrl,
      AUTH_SECRET: process.env.AUTH_SECRET,
      NEXTAUTH_URL: baseURL,
      APP_URL: baseURL,
      // All browser suites use a disposable DB and non-deliverable credentials.
      RESEND_API_KEY: "re_test_invalid_never_deliver",
      EMAIL_FROM: "Akıllı Bakkal <fixture@example.invalid>",
    },
  },
});
