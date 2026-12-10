import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  consumeRateLimit: vi.fn(),
  findUser: vi.fn(),
  deleteTokens: vi.fn(),
  createToken: vi.fn(),
  sendEmail: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    user: { findUnique: mocks.findUser },
    passwordResetToken: {
      deleteMany: mocks.deleteTokens,
      create: mocks.createToken,
    },
  },
}));
vi.mock("@/lib/rate-limit", () => ({
  consumeRateLimit: mocks.consumeRateLimit,
}));
vi.mock("@/lib/mail", () => ({
  sendPasswordResetEmail: mocks.sendEmail,
}));
vi.mock("@/lib/app-url", () => ({
  getAppUrl: () => new URL("https://example.test"),
}));

import { requestPasswordReset } from "@/app/forgot-password/actions";

const genericMessage =
  "Bu e-posta kayıtlıysa şifre sıfırlama bağlantısı gönderilecektir.";
const unavailableMessage =
  "Şifre sıfırlama isteği şu anda işlenemiyor. Lütfen daha sonra tekrar deneyin.";

describe("PostgreSQL password reset request", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.consumeRateLimit.mockResolvedValue({ allowed: true });
    mocks.findUser.mockResolvedValue({ id: "user-1", active: true });
    mocks.deleteTokens.mockResolvedValue({ count: 0 });
    mocks.createToken.mockResolvedValue({});
    mocks.sendEmail.mockResolvedValue(undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("reports a safe service error when the rate-limit database query fails", async () => {
    mocks.consumeRateLimit.mockRejectedValue(
      new Error("database credentials must not be returned"),
    );

    await expect(
      requestPasswordReset("owner@example.test"),
    ).resolves.toEqual({
      success: false,
      error: unavailableMessage,
    });
    expect(mocks.findUser).not.toHaveBeenCalled();
    expect(console.error).toHaveBeenCalledWith(
      "Password reset request preparation failed.",
      { errorName: "Error" },
    );
  });

  it("keeps the confirmation account-neutral when no user exists", async () => {
    mocks.findUser.mockResolvedValue(null);

    await expect(
      requestPasswordReset("missing@example.test"),
    ).resolves.toEqual({ success: true, message: genericMessage });
    expect(mocks.sendEmail).not.toHaveBeenCalled();
  });

  it("keeps the confirmation account-neutral when email delivery fails", async () => {
    mocks.sendEmail.mockRejectedValue(new Error("provider failure"));

    await expect(
      requestPasswordReset("owner@example.test"),
    ).resolves.toEqual({ success: true, message: genericMessage });
    expect(mocks.deleteTokens).toHaveBeenCalledTimes(2);
  });
});
