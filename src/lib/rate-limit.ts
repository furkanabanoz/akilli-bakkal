import "server-only";

import { createHmac } from "crypto";
import { prisma } from "@/lib/prisma";

type RateLimitState = {
  attempts: number;
  resetAt: Date;
};

function createBucketKey(scope: string, subject: string) {
  const secret = process.env.AUTH_SECRET ?? process.env.NEXTAUTH_SECRET;

  if (!secret) {
    throw new Error("AUTH_SECRET or NEXTAUTH_SECRET must be configured.");
  }

  return createHmac("sha256", secret)
    .update(`${scope}:${subject}`)
    .digest("hex");
}

export async function consumeRateLimit(
  scope: string,
  subject: string,
  limit: number,
  windowMs: number,
) {
  if (!scope || !subject || !Number.isInteger(limit) || limit < 1) {
    throw new Error("Invalid rate limit configuration.");
  }

  if (!Number.isFinite(windowMs) || windowMs < 1) {
    throw new Error("Invalid rate limit window.");
  }

  const key = createBucketKey(scope, subject);
  const now = new Date();
  const resetAt = new Date(now.getTime() + windowMs);

let states: RateLimitState[];

try {
  states = await prisma.$queryRaw<RateLimitState[]>`
    INSERT INTO "RateLimitBucket" ("key", "attempts", "resetAt")
    VALUES (${key}, 1, ${resetAt})
    ON CONFLICT ("key") DO UPDATE
    SET
      "attempts" = CASE
        WHEN "RateLimitBucket"."resetAt" <= ${now} THEN 1
        ELSE LEAST("RateLimitBucket"."attempts" + 1, ${limit + 1})
      END,
      "resetAt" = CASE
        WHEN "RateLimitBucket"."resetAt" <= ${now} THEN ${resetAt}
        ELSE "RateLimitBucket"."resetAt"
      END
    RETURNING "attempts", "resetAt"
  `;
} catch (error) {
  console.error("RATE LIMIT SQL ERROR:", {
    name: error instanceof Error ? error.name : "Unknown",
    code: (error as { code?: string }).code,
  });

  throw error;
}

  if (Math.random() < 0.02) {
    try {
      await prisma.rateLimitBucket.deleteMany({ where: { resetAt: { lt: now } } });
    } catch (error) {
      console.warn("Expired rate limit buckets could not be removed:", error instanceof Error ? error.name : "Unknown");
    }
  }

  const state = states[0];
  if (!state) {
    throw new Error("Rate limit state was not returned by the database.");
  }

  return {
    allowed: state.attempts <= limit,
    retryAfterSeconds: Math.max(
      0,
      Math.ceil((state.resetAt.getTime() - now.getTime()) / 1000),
    ),
  };
}

export async function clearRateLimit(scope: string, subject: string) {
  const key = createBucketKey(scope, subject);

  await prisma.rateLimitBucket.deleteMany({
    where: { key },
  });
}
