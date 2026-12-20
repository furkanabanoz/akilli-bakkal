import { expect, it, vi } from "vitest";
import { readBoundedJson } from "@/lib/bounded-json";

vi.mock("server-only", () => ({}));

it("bounds incoming JSON by UTF-8 bytes even when no content length is declared", async () => {
  const input = JSON.stringify({ label: "öğüşi" });
  const request = () => new Request("http://localhost", { method: "POST", body: input });
  expect(await readBoundedJson(request(), input.length)).toEqual({ ok: false, status: 413 });
  expect(await readBoundedJson(request(), Buffer.byteLength(input))).toEqual({ ok: true, value: { label: "öğüşi" } });
});

it("rejects malformed, empty and oversized declared bodies", async () => {
  const bad = new Request("http://localhost", { method: "POST", body: "{" });
  expect(await readBoundedJson(bad, 4)).toEqual({ ok: false, status: 400 });
  expect(await readBoundedJson(new Request("http://localhost", { method: "POST" }), 4)).toEqual({ ok: false, status: 400 });
  const large = new Request("http://localhost", { method: "POST", body: "{}", headers: { "content-length": "50" } });
  expect(await readBoundedJson(large, 4)).toEqual({ ok: false, status: 413 });
});
