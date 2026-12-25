import { describe, expect, it } from "vitest";
import {
  detectExpenseSpike,
  detectExpenseIncrease,
} from "../../src/lib/smart-assistant/anomalies";

describe("Expense spike detection", () => {
  const stable = Array<string>(14).fill("500");

  it("detects large increases with zero MAD", () => {
    const result = detectExpenseSpike(stable, "5000");
    expect(result?.direction).toBe("up");
    expect(result?.baseline.toString()).toBe("500");
    expect(result?.actual.toString()).toBe("5000");
    expect(result?.days).toBe(14);
  });

  it("ignores unchanged expenses", () => {
    expect(detectExpenseSpike(stable, "500")).toBeNull();
  });

  it("ignores small increases", () => {
    expect(detectExpenseSpike(stable, "550")).toBeNull();
  });

  it("ignores expense decreases", () => {
    expect(detectExpenseSpike(stable, "100")).toBeNull();
  });

  it("rejects insufficient history", () => {
    expect(detectExpenseSpike(stable.slice(0, 13), "5000")).toBeNull();
  });

  it("does not infer an anomaly from a zero baseline", () => {
    expect(detectExpenseSpike(Array<string>(14).fill("0"), "5000")).toBeNull();
  });

  it("requires a meaningful absolute increase", () => {
    expect(detectExpenseSpike(Array<string>(14).fill("10"), "30")).toBeNull();
  });

  it("rejects malformed and non-finite inputs", () => {
    for (const invalid of ["invalid", "NaN", "Infinity", "-Infinity"]) {
      expect(detectExpenseSpike(stable, invalid)).toBeNull();
      expect(detectExpenseSpike([...stable, invalid], "5000")).toBeNull();
    }
  });

  it("rejects negative expense inputs", () => {
    expect(detectExpenseSpike(stable, "-5000")).toBeNull();
    expect(detectExpenseSpike([...stable, "-1"], "5000")).toBeNull();
  });

  it("preserves existing nonzero MAD detection", () => {
    const history = Array.from({ length: 14 }, (_, i) => String(10 + i % 4));
    expect(detectExpenseSpike(history, "80")).toEqual(
      detectExpenseIncrease(history, "80")
    );
    expect(detectExpenseSpike(history, "80")?.direction).toBe("up");
    expect(detectExpenseIncrease(stable, "5000")).toBeNull();
  });
});
