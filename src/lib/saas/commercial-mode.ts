/** Free-first release. Charging and enforcement are distinct, explicit opt-ins. */
export function paidBillingEnabled() {
  return process.env.SAAS_BILLING_ENABLED === "true";
}

export function commercialEnforcementEnabled() {
  return paidBillingEnabled() && process.env.SAAS_ENFORCE_SUBSCRIPTIONS === "true";
}
