import type { BillingProductType } from "#lib/api/types.ts";

export function newIdempotencyKey(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

interface PendingCheckoutContext {
  productType: BillingProductType;
  txRef: string;
}

const PENDING_CHECKOUT_KEY = "calyphant:pending-checkout";

// Flutterwave's redirect query params aren't part of the documented contract, so we
// can't rely on them to carry product_type back to us. Stash it client-side instead,
// keyed by tx_ref (which Flutterwave's redirect params do consistently include).
export function stashPendingCheckout(ctx: PendingCheckoutContext) {
  if (typeof sessionStorage === "undefined") return;
  sessionStorage.setItem(PENDING_CHECKOUT_KEY, JSON.stringify(ctx));
}

export function consumePendingCheckout(txRef: string | null): PendingCheckoutContext | null {
  if (typeof sessionStorage === "undefined") return null;
  const raw = sessionStorage.getItem(PENDING_CHECKOUT_KEY);
  if (!raw) return null;
  sessionStorage.removeItem(PENDING_CHECKOUT_KEY);
  try {
    const parsed = JSON.parse(raw) as PendingCheckoutContext;
    if (txRef && parsed.txRef !== txRef) return null;
    return parsed;
  } catch {
    return null;
  }
}
