import "server-only";
import { headers } from "next/headers";
import { isIP } from "node:net";
import { consumeRateLimit } from "@/lib/rate-limit";

/** Vercel overwrites this forwarded header with the request's external address.
 * Never trust an arbitrary x-forwarded-for on a self-hosted instance.
 */
export async function allowPublicRegistrationAction(scope: "register" | "resend" | "invite") {
  if (process.env.VERCEL === "1") {
    const requestHeaders = await headers();
    const address = requestHeaders.get("x-vercel-forwarded-for")?.split(",")[0]?.trim();
    if (address && isIP(address)) {
      const client = await consumeRateLimit("public-account-" + scope, address, 20, 60 * 60 * 1000);
      if (!client.allowed) return false;
    }
  }
  // Also cap aggregate work, including requests without a trusted address.
  const total = await consumeRateLimit("public-account-total-" + scope, "public", 500, 60 * 60 * 1000);
  return total.allowed;
}
