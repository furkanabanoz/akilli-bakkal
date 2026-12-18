export const wasteDetails = {
  SPOILAGE: { label: "Bozulma", reason: "WASTE" },
  EXPIRED: { label: "Son kullanma tarihi geçmesi", reason: "EXPIRED" },
  BREAKAGE: { label: "Kırılma", reason: "DAMAGED" },
  DAMAGE: { label: "Hasar", reason: "DAMAGED" },
  LOSS: { label: "Kayıp", reason: "WASTE" },
  THEFT: { label: "Hırsızlık", reason: "WASTE" },
  OTHER: { label: "Diğer fire / zayi", reason: "WASTE" },
} as const;

export function normalizeWasteReason(raw: string, note: string) {
  if (!raw.startsWith("WASTE:")) return { reason: raw, note: note.trim() };
  const code = raw.slice(6);
  if (!Object.hasOwn(wasteDetails, code)) throw new Error("REASON_REQUIRED");
  const detail = wasteDetails[code as keyof typeof wasteDetails];
  if (code === "OTHER" && note.trim().length < 3) throw new Error("NOTE_REQUIRED");
  const normalized = `[ZAYI:${code}] ${detail.label}${note.trim() ? ` — ${note.trim()}` : ""}`;
  if (normalized.length > 300) throw new Error("NOTE_TOO_LONG");
  return { reason: detail.reason, note: normalized };
}
