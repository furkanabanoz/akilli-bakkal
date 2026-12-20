import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GET as barkodoku } from "@/app/api/barkodoku/search/route";
import { GET as nekaca } from "@/app/api/nekaca/search/route";

const boundary = vi.hoisted(() => ({ user: vi.fn(), limit: vi.fn() }));
vi.mock("@/lib/auth-guard", () => ({ getVerifiedUser: boundary.user }));
vi.mock("@/lib/rate-limit", () => ({ consumeRateLimit: boundary.limit }));

afterEach(() => {
  vi.resetAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("provider boundaries", () => {
  it("denies anonymous and quota-exhausted barcode lookups without contacting the provider", async () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    const request = new NextRequest("http://localhost/api/barkodoku/search?barcode=12345678");
    boundary.user.mockResolvedValueOnce(null).mockResolvedValueOnce({ storeId: "local-store" });
    boundary.limit.mockResolvedValue({ allowed: false, retryAfterSeconds: 30 });
    expect((await barkodoku(request)).status).toBe(401);
    const response = await barkodoku(request);
    expect(response.status).toBe(429);
    expect(response.headers.get("Retry-After")).toBe("30");
    expect(fetch).not.toHaveBeenCalled();
  });

  it("returns only display fields and does not follow provider redirects", async () => {
    vi.stubEnv("BARKODOKU_USER_KEY", "fixture-user");
    vi.stubEnv("BARKODOKU_API_KEY", "fixture-key");
    boundary.user.mockResolvedValue({ storeId: "local-store" });
    boundary.limit.mockResolvedValue({ allowed: true });
    const fetch = vi.fn().mockResolvedValueOnce(Response.json({ token: "fixture-token" }))
      .mockResolvedValueOnce(Response.json([{ barcode: "12345678", text: "Example", prices: [{ internalField: "hidden" }],
        unexpectedProviderField: "hidden" }]));
    vi.stubGlobal("fetch", fetch);
    const result = await barkodoku(new NextRequest("http://localhost/api/barkodoku/search?barcode=12345678"));
    expect(await result.json()).toEqual([{ barcode: "12345678", text: "Example", priceCount: 1 }]);
    for (const [, init] of fetch.mock.calls) expect(init.redirect).toBe("error");
  });

  it("does not relay provider diagnostics or off-provider product links", async () => {
    vi.stubEnv("NEKACA_API_KEY", "fixture-key");
    boundary.limit.mockResolvedValue({ allowed: true });
    const item = { id: 1, name: "Example", price: { min: 10, currency: "TRY", offer_count: 1 } };
    const fetch = vi.fn().mockResolvedValueOnce(Response.json({ internalMessage: "not public" }, { status: 403 }))
      .mockResolvedValueOnce(Response.json({ items: [{ ...item, url: "https://example.invalid/item" },
        { ...item, url: "https://www.nekaca.com/item", extra: "not public" }] }));
    vi.stubGlobal("fetch", fetch);
    const request = new NextRequest("http://localhost/api/nekaca/search?q=example");
    const failure = await nekaca(request);
    expect(failure.status).toBe(502);
    expect(await failure.text()).not.toContain("not public");
    const data = await (await nekaca(request)).json();
    expect(data.items).toHaveLength(1);
    expect(data.items[0]).toMatchObject({ url: "https://www.nekaca.com/item" });
    expect(data.items[0]).not.toHaveProperty("extra");
    expect(fetch.mock.calls[0][1].redirect).toBe("error");
  });
});
