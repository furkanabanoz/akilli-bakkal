import { expect, it } from "vitest";
import { parseQuestion, resolveAssistantQuestion } from "../../src/lib/smart-assistant/conversation";

it.each([
  ["Bu ay nakit satışlarım ne kadar?", "cash-sales"],
  ["Bu ay veresiye satışlarım ne kadar?", "credit-sales"],
  ["Bu ay brüt kâr marjım ne kadar?", "margin"],
  ["Bu ay işlem sayım kaç?", "transaction-count"],
  ["Bu ay kayıtlı gider sonrası brüt kârım ne kadar?", "operating-result"],
])("routes %s and preserves follow-up intent", (question, intent) => {
  expect(parseQuestion(question)).toEqual({ intent, period: "month" });
  expect(resolveAssistantQuestion("Peki dün?", { intent })).toEqual({ intent, period: "yesterday" });
});
