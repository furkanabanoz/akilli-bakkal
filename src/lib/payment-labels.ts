export function paymentMethodLabel(method: string) {
  switch (method) {
    case "CASH":
      return "Nakit";
    case "CARD":
      return "Kart";
    case "CREDIT":
      return "Veresiye";
    case "MIXED":
      return "Çoklu ödeme";
    default:
      return method;
  }
}
