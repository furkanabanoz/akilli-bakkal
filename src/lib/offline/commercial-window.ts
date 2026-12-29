/** A local usability guard, not a cryptographic authorization decision.
 * The server still checks paid access at the moment of synchronization.
 * Never trust a browser time to backdate a transaction or bypass server checks.
 */
export function offlineCommercialWindowAllowsSale(
  session: { commercialWriteUntil?: string | null; lastVerifiedAt: string },
  now = Date.now(),
): boolean {
  if (session.commercialWriteUntil == null) return true; // legacy/disabled and pre-rollout catalogs
  const deadline = Date.parse(session.commercialWriteUntil);
  const lastVerified = Date.parse(session.lastVerifiedAt);
  return Number.isFinite(now) && Number.isFinite(deadline) && Number.isFinite(lastVerified)
    && now < deadline && now + 60_000 >= lastVerified;
}
