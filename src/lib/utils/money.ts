import type { BillingCurrency } from "#lib/api/types.ts";

export function formatMoney(minorUnits: number, currency: BillingCurrency): string {
  const amount = minorUnits / 100;
  if (currency === "NGN") {
    return `₦${amount.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }
  return new Intl.NumberFormat("en-US", { style: "currency", currency }).format(amount);
}
