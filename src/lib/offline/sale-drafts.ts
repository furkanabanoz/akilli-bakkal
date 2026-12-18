import type { OnlineCheckoutArgs } from "./online-checkout";
import type { OfflineScope } from "./types";
import type { MixedSplitMode } from "../mixed-payment";

export interface DraftContent {
  campaignQuote?: {
    key: string;
    token: string;
    expiresAt: number;
    total: string;
    subtotal: string;
    discountTotal: string;
    applied: { productId: string; discount: string }[];
    lines?: { productId: string; lineTotal: string }[];
  } | null;
  items: { productId: string; quantity: number }[];
  prices: Record<string, { price: number; vatRate: number; name: string }>;
  quantityInputs: Record<string, string>;
  paymentMethod: "CASH" | "CARD" | "CREDIT" | "MIXED";
  cashSplitInput: string;
  cardSplitInput: string;
  creditSplitInput: string;
  mixedSplitMode?: MixedSplitMode;
  undoBeforeLastAdd?: (Pick<DraftContent, "items" | "prices" | "quantityInputs"> & {
    productId?: string; addedQuantity?: number;
  }) | null;
  customer: { id: string; name: string } | null;
  discountInput: string;
  cashReceivedInput: string;
}

export interface SaleDraft extends DraftContent {
  id: string;
  name: string;
  note: string;
  createdAt: string;
  updatedAt: string;
  operationId: string;
  status: "EDITING" | "HELD" | "SUBMITTING" | "UNCERTAIN";
  attempt: { fingerprint: string; idempotencyKey: string } | null;
  channel: "ONLINE" | "OFFLINE" | null;
  checkoutArgs?: OnlineCheckoutArgs;
}

export interface DraftWorkspace extends OfflineScope {
  revision: number;
  activeId: string;
  drafts: SaleDraft[];
}

export function newSaleDraft(number = 1): SaleDraft {
  const now = new Date().toISOString();
  return {
    id: crypto.randomUUID(), name: `Satış ${number}`, note: "", createdAt: now, updatedAt: now,
    operationId: crypto.randomUUID(), status: "EDITING", attempt: null, channel: null,
    items: [], prices: {}, quantityInputs: {}, paymentMethod: "CASH", customer: null,
    cashSplitInput: "0", cardSplitInput: "0", creditSplitInput: "0", mixedSplitMode: "CASH",
    discountInput: "0", cashReceivedInput: "",
  };
}

export function isEmptyDraft(draft: SaleDraft) {
  return !draft.items.length && !draft.customer && !draft.note.trim() &&
    Number(draft.discountInput.replace(",", ".")) === 0 && draft.status === "EDITING";
}
