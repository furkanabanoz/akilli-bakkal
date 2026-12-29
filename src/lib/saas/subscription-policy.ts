// Pure window policy shared by pilot commercial authorization and billing.
export type SubscriptionState = "TRIAL" | "ACTIVE" | "PAST_DUE" | "CANCELED" | "SUSPENDED";
export type AccessMode = "FULL" | "READ_ONLY";
export type SubscriptionWindow = {
  state: SubscriptionState;
  accessUntil: Date;
  graceUntil: Date | null;
};

export function subscriptionAccess(window: SubscriptionWindow, now: Date): AccessMode {
  const time = now.getTime();
  const end = window.accessUntil.getTime();
  const grace = window.graceUntil?.getTime() ?? end;
  if (![time, end, grace].every(Number.isFinite) || grace < end) return "READ_ONLY";
  switch (window.state) {
    case "TRIAL":
    case "CANCELED":
      return time < end ? "FULL" : "READ_ONLY";
    case "ACTIVE":
    case "PAST_DUE":
      return time < grace ? "FULL" : "READ_ONLY";
    case "SUSPENDED":
    default:
      return "READ_ONLY";
  }
}
