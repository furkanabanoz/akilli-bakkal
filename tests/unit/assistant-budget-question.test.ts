import { describe, expect, it } from "vitest";
import { parseQuestion, resolveAssistantQuestion } from "@/lib/smart-assistant/conversation";

describe("Assistant budget questions", () => {
  it.each([
    ["20.000", "20000"],
    ["20000", "20000"],
    ["1.250,50", "1250.50"],
    ["1250.50", "1250.50"],
    ["20 bin", "20000"],
    ["2,5 bin", "2500"],
    ["0", "0"],
    ["9.999.999.999,99", "9999999999.99"],
  ])("reads budget %s", (input, budget) => {
    expect(parseQuestion(`${input} TL bütçeyle hangi ürünleri almalıyım?`))
      .toEqual({ intent: "purchase", budget });
  });

  it.each([
    "-500", "+500", "1e5", "1,234.56",
    "1.234.56", "10000000000",
    "10000000 bin", "0.125",
    "20 TL veya 30",
    "- 500", "+ 500", "1 000", "20 000",
    "100 veya 200", "100 ile 200",
    "100 - 200", "500 + 200",
  ])("rejects invalid budget %s", input => {
    expect(parseQuestion(`${input} TL bütçeyle hangi ürünleri almalıyım?`))
      .toBeNull();
  });

  it("supports budget changes in follow-up questions", () => {
    expect(resolveAssistantQuestion("Peki 1.250,50 TL olursa?", {
      intent: "purchase", budget: "2000", count: 8,
    })).toMatchObject({ intent: "purchase", budget: "1250.50" });
  });

  it("rejects an oversized previous budget", () => {
    expect(resolveAssistantQuestion("Taslağı hazırla", {
      intent: "purchase", budget: "99999999999", count: 8,
    })).toBeNull();
  });
});
