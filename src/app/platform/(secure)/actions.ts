"use server";

import { revalidatePath } from "next/cache";
import { requirePlatformAdminForMutation } from "@/lib/saas/admin-auth";
import {
  BillingError, createPlan, setPlanEnabled, createPrice, enrollTrial,
  recordBankPayment, reverseBankPayment, setSubscriptionState,
} from "@/lib/saas/billing";
import { parseEntitlements } from "@/lib/saas/billing-policy";

export type PlatformActionResult = { status: "idle" | "ok" | "error"; message: string };

function text(form: FormData, key: string, max = 200) {
  const value = form.get(key);
  if (typeof value !== "string" || value.length > max) throw new Error("INVALID_INPUT");
  return value.trim();
}
function integer(form: FormData, key: string) {
  const val = text(form, key, 10);
  if (!/^\d+$/.test(val)) throw new Error("INVALID_INPUT");
  const number = Number(val);
  if (!Number.isSafeInteger(number)) throw new Error("INVALID_INPUT");
  return number;
}
function optionalLimit(form: FormData, key: string) {
  return text(form, key, 10) === "" ? null : integer(form, key);
}
// No float multiplication or locale ambiguity: form values are decimal TRY.
function minorAmount(form: FormData, key: string) {
  const val = text(form, key, 16);
  if (!/^\d{1,8}(?:[.,]\d{1,2})?$/.test(val)) throw new Error("INVALID_INPUT");
  const [whole, fraction = ""] = val.replace(",", ".").split(".");
  const result = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  if (!Number.isSafeInteger(result)) throw new Error("INVALID_INPUT");
  return result;
}
function receivedDate(form: FormData) {
  const str = text(form, "receivedAt", 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(str)) throw new Error("INVALID_INPUT");
  const date = new Date(str + "T00:00:00+03:00");
  if (!Number.isFinite(date.getTime()) || new Date(date.getTime() + 3 * 3600000).toISOString().slice(0, 10) !== str) throw new Error("INVALID_INPUT");
  return date;
}

export async function platformMutation(_previous: PlatformActionResult, form: FormData): Promise<PlatformActionResult> {
  const actor = await requirePlatformAdminForMutation();
  try {
    const operation = text(form, "operation");
    const requestId = text(form, "requestId", 80);
    switch (operation) {
      case "create-plan":
        await createPlan(actor, { requestId, code: text(form, "code", 40), name: text(form, "name", 100) });
        break;
      case "enable-plan": {
        const enabled = text(form, "enabled");
        if (enabled !== "true" && enabled !== "false") throw new Error("INVALID_INPUT");
        await setPlanEnabled(actor, { requestId, planId: text(form, "planId"), enabled: enabled === "true" });
        break;
      }
      case "create-price": {
        const interval = text(form, "interval");
        if (interval !== "MONTH" && interval !== "YEAR") throw new Error("INVALID_INPUT");
        const entitlements = parseEntitlements({
          maxUsers: optionalLimit(form, "maxUsers"),
          maxProducts: optionalLimit(form, "maxProducts"),
          modules: form.getAll("module"),
        });
        await createPrice(actor, { requestId, planId: text(form, "planId"), interval, amountMinor: minorAmount(form, "amount"), entitlements });
        break;
      }
      case "enroll":
        await enrollTrial(actor, { requestId, storeId: text(form, "storeId"), priceId: text(form, "priceId"), trialDays: integer(form, "trialDays") });
        break;
      case "payment": {
        const bankAccount = process.env.SAAS_BANK_ACCOUNT_NAMESPACE;
        if (!bankAccount || text(form, "bankVerified") !== "yes") throw new BillingError("BANK_CONFIRMATION_REQUIRED", "Doğrulanmış banka hesabı ve dekont teyidi gerekiyor.");
        await recordBankPayment(actor, {
          requestId, subscriptionId: text(form, "subscriptionId"), priceId: text(form, "priceId"),
          bankAccount, bankReference: text(form, "bankReference", 150),
          amountMinor: minorAmount(form, "amount"), receivedAt: receivedDate(form), graceDays: integer(form, "graceDays"),
        });
        break;
      }
      case "reverse":
        await reverseBankPayment(actor, { requestId, paymentId: text(form, "paymentId"), reason: text(form, "reason", 500) });
        break;
      case "state": {
        const state = text(form, "state");
        if (state !== "ACTIVE" && state !== "CANCELED" && state !== "SUSPENDED") throw new Error("INVALID_INPUT");
        await setSubscriptionState(actor, { requestId, subscriptionId: text(form, "subscriptionId"), state });
        break;
      }
      default: throw new Error("INVALID_INPUT");
    }
    revalidatePath("/platform");
    revalidatePath("/platform/billing");
    revalidatePath("/subscription");
    revalidatePath("/tanitim");
    return { status: "ok", message: "İşlem kaydedildi." };
  } catch (error) {
    if (error instanceof BillingError) return { status: "error", message: error.message };
    return { status: "error", message: "İşlem tamamlanamadı. Alanları kontrol edin ve tekrar deneyin." };
  }
}
