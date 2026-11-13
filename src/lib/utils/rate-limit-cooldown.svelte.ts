import type { ApiFailure } from "#lib/api/types.ts";

// Reads the standard Retry-After header (slowapi's default 429 handler sends
// seconds, not an HTTP-date) and falls back to a fixed cooldown when absent.
// Billing checkout routes are limited to 3 requests per 10 minutes
// (RATE_LIMIT_BILLING_PURCHASE_INTENT), so the fallback mirrors that window.
const DEFAULT_COOLDOWN_SECONDS = 600;

export function createRateLimitCooldown() {
  let secondsRemaining = $state(0);
  let timer: ReturnType<typeof setInterval> | undefined;

  function start(failure: ApiFailure) {
    const header = failure.meta.headers.get("Retry-After");
    const parsed = header ? Number.parseInt(header, 10) : NaN;
    secondsRemaining = Number.isFinite(parsed) && parsed > 0 ? parsed : DEFAULT_COOLDOWN_SECONDS;

    if (timer) clearInterval(timer);
    timer = setInterval(() => {
      secondsRemaining -= 1;
      if (secondsRemaining <= 0) {
        clearInterval(timer);
        timer = undefined;
      }
    }, 1000);
  }

  function stop() {
    if (timer) clearInterval(timer);
    timer = undefined;
    secondsRemaining = 0;
  }

  return {
    get secondsRemaining() {
      return secondsRemaining;
    },
    get active() {
      return secondsRemaining > 0;
    },
    start,
    stop,
  };
}
