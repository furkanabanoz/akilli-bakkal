// Bounded local diagnostic marks: phase names and timing only, no identifiers,
// payment values or other user data. The next attempt replaces previous marks.
const prefix = "pos-checkout:";
const phases = ["start", "staged", "claimed", "server-result", "finished", "draft-removed"] as const;
type Phase = typeof phases[number];

export function markCheckoutPhase(phase: Phase) {
  // Diagnostics must never interfere with a payment or its recovery path.
  try {
    if (phase === "start") {
      for (const name of phases) performance.clearMarks(prefix + name);
    }
    performance.mark(prefix + phase);
  } catch { /* User Timing is optional. */ }
}
