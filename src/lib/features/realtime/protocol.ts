// The socket's URL, close codes and waits, from the Reconnection Strategy in
// `sse-pubsub-websocket.md` (F5).

/** Never reconnect: no token (4001), access revoked (4003), a frame over 64 KB (1009). */
export const STOP_CODES: ReadonlySet<number> = new Set([4001, 4003, 1009]);
/** Client bugs: the console sent no token or too big a frame. Reported when they happen. */
export const BUG_CODES: ReadonlySet<number> = new Set([4001, 1009]);
/** The connection cap (4009) and the ingress rate limit (1008) start the slow ladder. */
const SLOW_CODES: ReadonlySet<number> = new Set([4009, 1008]);

const SLOW = [5_000, 10_000, 20_000, 30_000];
const FAST = [1_000, 2_000, 4_000, 8_000, 30_000];
/** Each wait is spread over ±20 %, so tabs that lost the same server do not return together. */
const JITTER = 0.2;

/**
 * The wait before reconnect number `attempt` (0 for the first) after a close with `code`. `random`
 * is `Math.random` outside specs.
 */
export function backoffDelay(code: number, attempt: number, random: () => number): number {
  const ladder = SLOW_CODES.has(code) ? SLOW : FAST;
  const base = ladder[Math.min(attempt, ladder.length - 1)];
  return Math.round(base * (1 - JITTER + 2 * JITTER * random()));
}

/** Our bridge for the workspace (`src/routes/api/ws/[workspaceId]`), which attaches the token. */
export function socketUrl(workspaceId: string, base: string): string {
  const url = new URL(`/api/ws/${encodeURIComponent(workspaceId)}`, base);
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  return url.toString();
}
