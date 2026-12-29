"use server";

import { requireCommercialWrite } from "@/lib/saas/tenant-access";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/auth-guard";
import { prisma } from "@/lib/prisma";
import { monthWindow } from "@/lib/monthly-plan";

export async function savePlan(form: FormData) {
  const { storeId, id } = await requireRole(["OWNER", "MANAGER"]);
  await requireCommercialWrite(storeId, "CASH");
  const month = String(form.get("month"));
  if (!monthWindow(month)) redirect("/cash/plan?error=1");
  const path = "/cash/plan?month=" + month;
  function amount(field: string, required = false) {
    const raw = String(form.get(field) ?? "").trim().replace(",", ".");
    if (!raw && !required) return null;
    if (!/^\d{1,10}(\.\d{1,2})?$/.test(raw) || (!required && Number(raw) <= 0))
      redirect(path + "&error=1");
    return raw;
  }
  const categoryId = String(form.get("categoryId") ?? "");
  const line = form.get("mode") === "expense";
  const values = line ? {} : { dailyGoal: amount("dailyGoal"), monthlyGoal: amount("monthlyGoal"),
    contributionPct: amount("contributionPct") };
  if (Number(values.contributionPct) > 100 || (line && !categoryId) || (!line && form.get("mode") !== "goals"))
    redirect(path + "&error=1");
  const budget = line ? { amount: amount("amount", true)!, fixed: form.get("fixed") === "on",
    recurring: form.get("recurring") === "on" } : null;
  await prisma.$transaction(async tx => {
    if (budget && !await tx.expenseCategory.findFirst({ where: { storeId, active: true, id: categoryId } }))
      redirect(path + "&error=1");
    await tx.monthlyPlan.upsert({ where: { storeId_month: { storeId, month } },
      create: { storeId, month, ...values }, update: values });
    if (budget) await tx.expenseBudget.upsert({
      where: { storeId_month_categoryId: { storeId, month, categoryId } },
      create: { storeId, month, categoryId, ...budget }, update: budget,
    });
    await tx.auditEvent.create({ data: { storeId, actorUserId: id, action: "MONTHLY_PLAN",
      details: JSON.stringify({ month, categoryId, budget, values }) } });
  });
  revalidatePath("/cash/plan");
  redirect(path + "&saved=1");
}
