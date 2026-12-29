// Provider-independent contract. No automatic adapter is registered until
// its real bank/device protocol and authorization can be verified.
export type CardTerminalConfiguration = {
  label: string;
  provider: string;
  model: string;
  enabled: boolean;
};

export function parseCardTerminalConfiguration(form: FormData): CardTerminalConfiguration | null {
  const values = ["label", "provider", "model"].map((key) => {
    const raw = form.get(key);
    return typeof raw === "string" ? raw.trim() : "";
  });
  if (values.some((value) => !value || value.length > 80 || /[\u0000-\u001f\u007f]/.test(value))) return null;
  return { label: values[0], provider: values[1], model: values[2], enabled: form.get("enabled") === "on" };
}

export type CardTerminalRequest = {
  operationId: string; // durable checkout ID; must be reused on retries
  storeId: string;
  terminalId: string;
  amountMinor: string; // positive integer kuruş; no floating-point amount
  currency: "TRY";
};

export type CardTerminalResult =
  | { status: "APPROVED"; providerReference: string; amountMinor: string }
  | { status: "DECLINED" | "CANCELLED" | "PENDING" | "UNKNOWN" };

export interface CardTerminalAdapter {
  testConnection(terminalId: string): Promise<{ connected: boolean }>;
  initiate(request: CardTerminalRequest): Promise<CardTerminalResult>;
  // A timeout must be queried, never blindly charged again.
  lookup(request: CardTerminalRequest): Promise<CardTerminalResult>;
  cancel(request: CardTerminalRequest): Promise<CardTerminalResult>;
}

export function terminalReadyForManual(configuration: CardTerminalConfiguration | null): boolean {
  return configuration?.enabled === true;
}

export function decodeCardTerminalConfiguration(details: string | null): CardTerminalConfiguration | null {
  try {
    const data: unknown = JSON.parse(details ?? "null");
    if (!data || typeof data !== "object" || !("mode" in data) || data.mode !== "MANUAL" ||
      !("enabled" in data) || typeof data.enabled !== "boolean") return null;
    const form = new FormData();
    for (const key of ["label", "provider", "model"] as const) {
      if (!(key in data)) return null;
      const value = (data as Record<string, unknown>)[key];
      if (typeof value !== "string") return null;
      form.set(key, value);
    }
    if (data.enabled) form.set("enabled", "on");
    return parseCardTerminalConfiguration(form);
  } catch { return null; }
}
