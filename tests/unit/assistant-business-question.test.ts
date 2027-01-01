import { expect, it } from "vitest";
import { businessQuestions, parseBusinessQuestion } from "@/lib/smart-assistant/business-question";
import { resolveAssistantQuestion } from "@/lib/smart-assistant/conversation";

it("routes all ten business questions to distinct supported intents", () => {
  expect(businessQuestions.map(parseBusinessQuestion)).toEqual([
    "daily-brief", "profit-diagnosis", "purchase-tomorrow", "idle-capital",
    "cash-risk", "collections", "supplier-compare", "profit-opportunities", "early-stock-risk", "top-actions",
  ]);
  expect(resolveAssistantQuestion(businessQuestions[2], null)?.intent).toBe("purchase");
  expect(parseBusinessQuestion("Mağaza dışındaki müşterilerin bakiyesi")).toBeNull();
});
