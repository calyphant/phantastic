/**
 * A wait the server asked for (`429` with `Retry-After`): a control stays disabled until it
 * passes, then comes back by itself. One timer at a time; `dispose` clears it on teardown.
 */
export function createWait() {
  let until = $state(0);
  let timer: ReturnType<typeof setTimeout> | undefined;
  return {
    /** Seconds left, or 0 when the control may be used. */
    get seconds() {
      return until > 0 ? Math.max(1, Math.ceil((until - Date.now()) / 1000)) : 0;
    },
    get waiting() {
      return until > 0;
    },
    start(seconds: number | null) {
      clearTimeout(timer);
      const wait = Math.max(1, seconds ?? 30);
      until = Date.now() + wait * 1000;
      timer = setTimeout(() => (until = 0), wait * 1000);
    },
    dispose() {
      clearTimeout(timer);
    },
  };
}
