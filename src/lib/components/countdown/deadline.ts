/** Where a countdown ends, on this browser's clock, in epoch milliseconds. */
export type CountdownSource =
  | {
      /** The server's `expires_at`. */
      expiresAt: string;
      /**
       * The server's clock when it answered (its `Date` header or a `server_time` field). The
       * difference from `receivedAt` corrects a browser clock that is ahead or behind.
       */
      serverNow?: string;
    }
  | {
      /** A relative lifetime, such as the `expires_in_seconds` of `CONFIRMATION_CHALLENGE`. */
      expiresInSeconds: number;
    };

/**
 * The deadline on the local clock. `receivedAt` is when the answer arrived here: a relative
 * lifetime counts from it, and a server time is compared with it. An unreadable time gives a
 * deadline that has already passed, so nothing stays open on a value no one can check.
 */
export function localDeadline(source: CountdownSource, receivedAt: number): number {
  if ("expiresInSeconds" in source) {
    return Number.isFinite(source.expiresInSeconds)
      ? receivedAt + source.expiresInSeconds * 1000
      : receivedAt;
  }
  const expires = Date.parse(source.expiresAt);
  if (Number.isNaN(expires)) return receivedAt;
  const server = source.serverNow === undefined ? Number.NaN : Date.parse(source.serverNow);
  const skew = Number.isNaN(server) ? 0 : receivedAt - server;
  return expires + skew;
}

/** `m:ss`, or `h:mm:ss` from an hour up, for the visible timer. */
export function formatRemaining(ms: number): string {
  const total = Math.ceil(Math.max(0, ms) / 1000);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = String(total % 60).padStart(2, "0");
  return hours > 0
    ? `${hours}:${String(minutes).padStart(2, "0")}:${seconds}`
    : `${minutes}:${seconds}`;
}
