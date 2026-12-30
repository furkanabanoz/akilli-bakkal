import { createTotpSecret } from "../src/lib/saas/admin-auth-crypto";
if (process.stdout.isTTY) process.exitCode = 1;
else process.stdout.write(createTotpSecret());
