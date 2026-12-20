import Decimal from "decimal.js";

export function parsePartyOpening(text: string): { type: "CUSTOMER" | "SUPPLIER"; id: string; balance: string }[] {
  if (text.length > 32_000) throw new Error("Dosya en fazla 32 KB olabilir.");
  const lines = text.replace(/^\uFEFF/, "").trim().split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  if (lines[0]?.toLowerCase() === "type;id;balance") lines.shift();
  if (!lines.length || lines.length > 100) throw new Error("1–100 satır girin.");
  const keys = new Set<string>();
  return lines.map((line, index) => {
    const [type, id, amount, extra] = line.split(";").map(value => value.trim());
    if ((type !== "CUSTOMER" && type !== "SUPPLIER") || !/^[\w-]{1,128}$/.test(id ?? "") ||
        !/^\d{1,10}(?:[.,]\d{1,2})?$/.test(amount ?? "") || extra !== undefined) {
      throw new Error(`${index + 1}. satırda tür, cari kimliği veya bakiye geçersiz.`);
    }
    const key = `${type}:${id}`;
    if (keys.has(key)) throw new Error(`${index + 1}. satır mükerrer.`);
    keys.add(key);
    return { type, id, balance: new Decimal(amount.replace(",", ".")).toFixed(2) };
  });
}
