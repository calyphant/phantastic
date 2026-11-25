/**
 * A clock for relative times ("2 minutes ago") that keeps them true while a page stays open (F5).
 * It ticks every `intervalMs` (a minute by default, the finest step `formatRelative` shows past
 * the first minute) and stops with the component, since the tick lives in an `$effect`. During
 * SSR it holds the render time.
 *
 * Call it during component initialisation: it owns an effect.
 */
export function createNow(intervalMs = 60_000) {
  let now = $state(Date.now());
  $effect(() => {
    now = Date.now();
    const timer = setInterval(() => (now = Date.now()), intervalMs);
    return () => clearInterval(timer);
  });
  return {
    get current() {
      return now;
    },
  };
}
