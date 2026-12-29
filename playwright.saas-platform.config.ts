import { defineConfig, devices } from "@playwright/test";
import "./tests/integration/safety";

const baseURL = process.env.PLAYWRIGHT_BASE_URL;
const app = process.env.SAAS_PLATFORM_PREVIEW_APP;
if (!baseURL || !app || process.env.SAAS_PLATFORM_E2E !== "1") throw new Error("Use an isolated SaaS platform test harness.");
const url = new URL(baseURL);
if (url.protocol !== "http:" || url.hostname !== "127.0.0.1" || !url.port || url.origin !== baseURL) throw new Error("Platform browser test must run against isolated loopback preview.");
if (process.env.SAAS_PLATFORM_ORIGIN !== baseURL || process.env.SAAS_PLATFORM_ENABLED !== "true" || !process.env.SAAS_PLATFORM_MFA_KEY) throw new Error("Isolated platform configuration required.");

export default defineConfig({
  testDir: "./tests/saas-e2e",
  testMatch: "**/platform.spec.ts",
  fullyParallel: false,
  workers: 1,
  timeout: 240_000,
  expect: { timeout: 20_000 },
  reporter: "list",
  outputDir: process.env.SAAS_PLATFORM_E2E_OUTPUT ?? "test-results/saas-platform",
  use: {
    ...devices["Desktop Chrome"], baseURL,
    launchOptions: process.env.SAAS_E2E_CHROMIUM ? { executablePath: process.env.SAAS_E2E_CHROMIUM, args: ["--no-sandbox"] } : undefined,
    trace: "off", screenshot: "off", // never record typed credentials into traces or failure screenshots
  },
  webServer: {
    cwd: app,
    command: `node ../../node_modules/next/dist/bin/next dev --hostname 127.0.0.1 --port ${url.port}`,
    url: `${baseURL}/platform/login`, reuseExistingServer: false, timeout: 180_000,
    stdout: "pipe", stderr: "pipe",
  },
});
