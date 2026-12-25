import Decimal from "decimal.js";
import { cashAllowance } from "./decision";
import { safePurchaseLimit } from "./finance-budget";

export function resolvePurchaseGuard(input: {
  manual: boolean;
  automatic: boolean;
  invalid: boolean;
  incomplete: boolean;
  drawer: string | null;
  reserve: Decimal | null;
  commitments: Decimal | null;
  knownDue: Decimal | null;
  capacity: Decimal | null;
}) {
  const required = input.manual || input.automatic;

  if (input.invalid) {
    return { required, blocked: true, limit: null };
  }

  if (!required) {
    return { required, blocked: false, limit: null };
  }

  if (input.incomplete) {
    return { required, blocked: true, limit: null };
  }

  if (input.manual && [input.commitments, input.knownDue].some(
    value => value === null || !value.isFinite() || value.lt(0)
  )) {
    return { required, blocked: true, limit: null };
  }

  const limit = input.manual
    ? cashAllowance(
        input.drawer,
        input.reserve,
        input.commitments !== null && input.knownDue !== null
          ? input.commitments.plus(input.knownDue)
          : null,
      )
    : safePurchaseLimit(input.capacity, input.reserve);

  return { required, blocked: limit === null, limit };
}
