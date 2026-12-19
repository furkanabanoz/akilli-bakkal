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
const prismaDev = ["postgres", "template1"].includes(databaseName) &&
  /^akilli-bakkal-test-\d+-[a-f0-9]{8}$/.test(serverName);
const isolatedPostgres = /^akilli_bakkal_acceptance_test_[a-f0-9]{12}$/.test(databaseName) &&
  databaseName === serverName;

if (
  !["postgres:", "postgresql:"].includes(parsedUrl.protocol) ||
  !allowedHosts.has(parsedUrl.hostname.replace(/^\[|\]$/g, "")) ||
  (!prismaDev && !isolatedPostgres)
) {
  throw new Error(
    "Refusing integration tests: DATABASE_URL must target a temporary local test server.",
  );
}
