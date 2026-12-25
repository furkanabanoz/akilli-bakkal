import { describe, expect, it } from "vitest";
import Decimal from "decimal.js";
import { resolvePurchaseGuard } from "@/lib/smart-assistant/purchase-guard";

const d = (value: string | number) => new Decimal(value);

const base = {
  manual: false,
  automatic: false,
  invalid: false,
  incomplete: false,
  drawer: "10000",
  reserve: d(2000),
  commitments: d(1000),
  knownDue: d(3000),
  capacity: d(7000),
};

type Input = Parameters<typeof resolvePurchaseGuard>[0];

describe("Shared assistant purchase guard", () => {
  const cases: {
    name: string;
    input: Partial<Input>;
    required: boolean;
    blocked: boolean;
    limit: string | null;
  }[] = [
    { name: "no guard", input: {}, required: false, blocked: false, limit: null },
    { name: "manual guard", input: { manual: true }, required: true, blocked: false, limit: "4000" },
    { name: "automatic guard", input: { automatic: true }, required: true, blocked: false, limit: "5000" },
    { name: "manual priority", input: { manual: true, automatic: true }, required: true, blocked: false, limit: "4000" },
    { name: "invalid input", input: { invalid: true }, required: false, blocked: true, limit: null },
    { name: "incomplete manual", input: { manual: true, incomplete: true }, required: true, blocked: true, limit: null },
    { name: "incomplete automatic", input: { automatic: true, incomplete: true }, required: true, blocked: true, limit: null },
    { name: "missing drawer", input: { manual: true, drawer: null }, required: true, blocked: true, limit: null },
    { name: "missing reserve", input: { manual: true, reserve: null }, required: true, blocked: true, limit: null },
    { name: "missing commitments", input: { manual: true, commitments: null }, required: true, blocked: true, limit: null },
    { name: "missing supplier debt", input: { manual: true, knownDue: null }, required: true, blocked: true, limit: null },
    { name: "missing capacity", input: { automatic: true, capacity: null }, required: true, blocked: true, limit: null },
    { name: "cash deficit", input: { manual: true, drawer: "100" }, required: true, blocked: false, limit: "0" },
    { name: "reserve exceeds capacity", input: { automatic: true, capacity: d(100) }, required: true, blocked: false, limit: "0" },
    { name: "invalid reserve", input: { manual: true, reserve: d(-1) }, required: true, blocked: true, limit: null },
    { name: "invalid capacity", input: { automatic: true, capacity: d("NaN") }, required: true, blocked: true, limit: null },
    { name: "negative commitments", input: { manual: true, commitments: d(-100) }, required: true, blocked: true, limit: null },
    { name: "negative supplier debt", input: { manual: true, knownDue: d(-100) }, required: true, blocked: true, limit: null },
    { name: "nonfinite commitments", input: { manual: true, commitments: d("Infinity") }, required: true, blocked: true, limit: null },
    { name: "nonfinite supplier debt", input: { manual: true, knownDue: d("NaN") }, required: true, blocked: true, limit: null },
    { name: "zero commitments", input: { manual: true, commitments: d(0) }, required: true, blocked: false, limit: "5000" },
  ];

  it.each(cases)("$name", ({ input, required, blocked, limit }) => {
    const result = resolvePurchaseGuard({ ...base, ...input });
    expect(result.required).toBe(required);
    expect(result.blocked).toBe(blocked);
    expect(result.limit?.toString() ?? null).toBe(limit);
  });
});
