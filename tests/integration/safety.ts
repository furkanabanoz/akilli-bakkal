const databaseUrl = process.env.DATABASE_URL;
const allowedHosts = new Set(["localhost", "127.0.0.1", "::1"]);

const serverName = process.env.AKILLI_BAKKAL_TEST_SERVER;
if (
  process.env.AKILLI_BAKKAL_TEST_RUN !== "1" ||
  !serverName ||
  !databaseUrl
) {
  throw new Error(
    "Integration tests must run through `pnpm test:integration`.",
  );
}

const parsedUrl = new URL(databaseUrl);
const databaseName = decodeURIComponent(parsedUrl.pathname.slice(1));

if (
  !["postgres:", "postgresql:"].includes(parsedUrl.protocol) ||
  !allowedHosts.has(parsedUrl.hostname.replace(/^\[|\]$/g, "")) ||
  !["postgres", "template1"].includes(databaseName) ||
  !/^akilli-bakkal-test-\d+-[a-f0-9]{8}$/.test(serverName) ||
  serverName !== process.env.AKILLI_BAKKAL_TEST_SERVER
) {
  throw new Error(
    "Refusing integration tests: DATABASE_URL must target the temporary local Prisma Dev server.",
  );
}
