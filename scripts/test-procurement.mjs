import { randomBytes } from "node:crypto";
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:net";
import { once } from "node:events";

const server = createServer().listen(0, "127.0.0.1");
await once(server, "listening");
const port = server.address().port;
server.close();
const dir = mkdtempSync(join(tmpdir(), "ak-procurement-"));
mkdirSync(".next", { recursive: true });
const app = mkdtempSync(join(process.cwd(), ".next", "procurement-"));
const data = join(dir, "cluster");
const key = randomBytes(32).toString("hex");
const name = "akilli_bakkal_acceptance_test_" + randomBytes(6).toString("hex");
const url = "postgresql://tester:" + key + "@127.0.0.1:" + port + "/" + name;
const env = { ...process.env, DATABASE_URL: url, DIRECT_URL: url, PGPASSWORD: key, PROCUREMENT_TEST_APP: app,
  PLAYWRIGHT_BASE_URL: "http://127.0.0.1:3100", AUTH_SECRET: randomBytes(32).toString("hex") };
function run(bin, args, stdio = "inherit") {
  const result = spawnSync(bin, args, { stdio, env, windowsHide: true });
  if (result.status !== 0) throw result.error ?? new Error(bin + " failed");
}
const pg = bin => join(process.env.PG_BIN ?? "C:/Program Files/PostgreSQL/18/bin", bin + ".exe");
let started = false;
try {
  for (const file of ["src", "public", "package.json", "tsconfig.json", "next.config.ts"])
    cpSync(file, join(app, file), { recursive: true, filter: path => !path.includes(".bak") });
  const file = join(dir, "password");
  writeFileSync(file, key, { mode: 0o600 });
  run(pg("initdb"), ["-D", data, "-U", "tester", "--auth=scram-sha-256", "--pwfile=" + file, "--locale=C", "--encoding=UTF8"]);
  run(pg("pg_ctl"), ["-D", data, "-l", join(dir, "pg.log"), "-o", "-h 127.0.0.1 -p " + port, "-w", "start"], "ignore");
  started = true;
  run(pg("createdb"), ["-h", "127.0.0.1", "-p", String(port), "-U", "tester", name]);
  run(process.execPath, ["node_modules/prisma/build/index.js", "migrate", "deploy"]);
  if (process.argv.includes("--build")) {
    run(process.execPath, ["node_modules/next/dist/bin/next", "build", app]);
  } else {
    const playwrightArgs = process.argv.slice(2);
    run(process.execPath, [
      "node_modules/@playwright/test/cli.js",
      "test",
      ...(playwrightArgs.length ? playwrightArgs : ["tests/e2e/procurement.spec.ts"]),
    ]);
  }
} finally {
  if (started) run(pg("pg_ctl"), ["-D", data, "-m", "fast", "-w", "stop"], "ignore");
  rmSync(dir, { recursive: true, force: true });
  rmSync(app, { recursive: true, force: true });
}
