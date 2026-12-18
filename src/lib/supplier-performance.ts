type CompletedOrder = {
  approvedAt: Date | null;
  expectedAt: Date | null;
  receipts: { purchase: { createdAt: Date } }[];
};

const istanbulDay = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Istanbul" });

export function supplierPerformance(orders: CompletedOrder[]) {
  let timed = 0, dated = 0, onTime = 0, elapsed = 0;
  for (const order of orders) {
    const last = order.receipts.reduce((max, row) =>
      Math.max(max, row.purchase.createdAt.getTime()), -Infinity);
    if (!order.approvedAt || last < order.approvedAt.getTime()) continue;
    timed++;
    elapsed += last - order.approvedAt.getTime();
    if (!order.expectedAt) continue;
    dated++;
    if (istanbulDay.format(last) <= order.expectedAt.toISOString().slice(0, 10)) onTime++;
  }
  return { timed, dated, onTime, averageDays: timed ? elapsed / timed / 86400000 : null };
}
