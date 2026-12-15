import { randomBytes } from "node:crypto";
import { spawnSync } from "node:child_process";
import { config } from "dotenv";

config({ path: ".env.test" });

if ((process.env.TEST_DATABASE_MODE ?? "prisma-dev") !== "prisma-dev") {
  throw new Error("TEST_DATABASE_MODE must be prisma-dev.");
}

const cliEnvironment = {
  ...process.env,
  DATABASE_URL: "postgresql://unused:unused@127.0.0.1:5432/unused",
  DIRECT_URL: "postgresql://unused:unused@127.0.0.1:5432/unused",
};

function pnpmCommand(args: string[]) {
  if (process.platform === "win32") {
    return {
      command: process.env.ComSpec ?? "cmd.exe",
      args: ["/d", "/s", "/c", `pnpm exec ${args.join(" ")}`],
    };
  }
  return { command: "pnpm", args: ["exec", ...args] };
}

function runPnpm(
  args: string[],
  environment: NodeJS.ProcessEnv,
  captureOutput = false,
) {
  const command = pnpmCommand(args);
  const result = spawnSync(command.command, command.args, {
    env: environment,
    stdio: captureOutput ? "pipe" : "inherit",
    encoding: captureOutput ? "utf8" : undefined,
  });
  if (result.error) throw result.error;
  return {
    status: result.status ?? 1,
    output:
      typeof result.stdout === "string" ? result.stdout : "",
  };
}

async function main() {
  const migrationCompatibility = await runIsolatedServer(
    ["vitest", "run", "--testNamePattern=migration.*compatibility"],
    false,
  );
  if (migrationCompatibility !== 0) {
    process.exitCode = migrationCompatibility;
    return;
  }

  const commerce = await runIsolatedServer(
    [
      "vitest",
      "run",
      "--testNamePattern=PostgreSQL",
    ],
    true,
  );
  process.exitCode = commerce;
}

async function runIsolatedServer(
  testCommand: string[],
  applyMigrationsFirst: boolean,
) {
  const serverName = `akilli-bakkal-test-${process.pid}-${randomBytes(4).toString("hex")}`;
  let serverStarted = false;
  let exitCode = 1;
  let testEnvironment: NodeJS.ProcessEnv | undefined;

  try {
    const start = runPnpm(
      ["prisma", "dev", "--name", serverName, "--detach"],
      cliEnvironment,
      true,
    );
    if (start.status !== 0) {
      console.error(start.output);
      throw new Error("Could not start the isolated Prisma Dev test server.");
    }
    serverStarted = true;

    const connectionString = start.output.match(
      /postgres(?:ql)?:\/\/[^\s"']+/,
    )?.[0];
    if (!connectionString) {
      console.error(start.output);
      throw new Error("Prisma Dev did not return a PostgreSQL connection URL.");
    }

    const databaseUrl = new URL(connectionString);
    if (
      !["postgres:", "postgresql:"].includes(databaseUrl.protocol) ||
      !["localhost", "127.0.0.1", "::1"].includes(
        databaseUrl.hostname.replace(/^\[|\]$/g, ""),
      ) ||
      databaseUrl.pathname !== "/template1"
    ) {
      throw new Error(
        "Refusing integration tests: Prisma Dev returned a non-local database URL.",
      );
    }

    testEnvironment = {
      ...process.env,
      DATABASE_URL: connectionString,
      DIRECT_URL: connectionString,
      AUTH_SECRET: randomBytes(32).toString("base64"),
      AKILLI_BAKKAL_TEST_RUN: "1",
      AKILLI_BAKKAL_TEST_SERVER: serverName,
    };
    console.log(`Started isolated PostgreSQL-compatible server ${serverName}.`);

    if (applyMigrationsFirst) {
      const migration = runPnpm(
        ["prisma", "migrate", "deploy"],
        testEnvironment,
      );
      if (migration.status !== 0) {
        exitCode = migration.status;
      } else {
        exitCode = runPnpm(testCommand, testEnvironment).status;
      }
    } else {
      exitCode = runPnpm(testCommand, testEnvironment).status;
    }
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    exitCode = 1;
  } finally {
    if (serverStarted) {
      const cleanupEnvironment = testEnvironment ?? cliEnvironment;
      const stop = runPnpm(
        ["prisma", "dev", "stop", serverName],
        cleanupEnvironment,
      );
      const remove = runPnpm(
        ["prisma", "dev", "rm", ...(stop.status === 0 ? [] : ["--force"]), serverName],
        cleanupEnvironment,
      );
      if (stop.status !== 0 || remove.status !== 0) {
        console.error(`Could not fully remove isolated server ${serverName}.`);
        exitCode = 1;
      } else {
        console.log(`Removed isolated test server ${serverName}.`);
      }
    }
  }

  return exitCode;
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
