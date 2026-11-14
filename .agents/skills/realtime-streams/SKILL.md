---
name: realtime-streams
description: Add or change SSE, WebSocket, pubsub, table streaming, AI streaming or polling. Use for any code that opens a connection or timer, including `$effect` and `onMount` that do.
---

# Real-time streams

Read `src/docs/api/sse-pubsub-websocket.md` (events, SSE and WebSocket routes). Grep the archive for `abort`, `destroy` and `effect` before writing code: four entries cover this class of bug.

## Every subscription has all five (C18)

1. **Scope filter**: events are checked against the active workspace and connection before they touch state. A late event from the previous workspace is dropped.
2. **Single listener**: opening twice closes the first, or is a no-op. Guard against `$effect` re-runs and remounts.
3. **Teardown**: close the reader or socket, clear timers, abort in-flight fetches, on destroy and on scope change.
4. **Bounded reconnect**: exponential backoff with a ceiling and an attempt or time limit, then a visible failed state with a manual retry.
5. **Resume without duplicates**: events carry ids or cursors. Replays are deduplicated by key.

## Rules

- Streamed `fetch` is read through one generator in `src/lib/api` (frame parsing, `AbortError` is a quiet end, `releaseLock` in `finally`). Write it once. Do not write a second parser.
- Streams are not generated from `openapi.json`. They stay hand written, behind the same wrapper layer.
- `onDestroy` also runs during SSR. Guard `window` and `document`, and never start a stream at construction time (C19, `svelte-ondestroy-runs-during-ssr`).
- An `$effect` that opens a connection returns its cleanup. It must not write the state it reads (C20, `svelte5-effect-self-reference-loop`).
- Thread the `AbortSignal` all the way to `fetch` (C15, `unguarded-abort-signal-plumbing`).
- Poll with a deadline and a visible timeout, and stop when the tab is hidden if the data is not urgent (C16).
- The workspace WebSocket is opened against our own route, `/api/ws/<workspace id>` (`src/routes/api/ws/[workspaceId]/+server.ts`), never against the backend: the backend wants the token in `?token=` and the browser holds no token (C10). The route attaches it and hands the upstream socket back, so frames and close codes arrive unchanged.
  - A handshake cannot show the browser a status. Call `enterWorkspace(id)` (the refresh endpoint) before connecting and after a handshake that fails, then reconnect within the usual bound. That call is also what reports a session that has ended.
  - The route runs on the Workers runtime only. `pnpm dev` (Vite) does not pass WebSocket upgrades to it; use `pnpm build` and `pnpm preview` to exercise realtime.
- A WebSocket close code of 4003 is an auth failure: follow the table in `auth-session`, do not reconnect in a loop.
- Streaming data is bounded in memory: cap the buffer and virtualise the view (C28).
- Through the `/api/v1` proxy a stream passes as a body stream. If a route needs a header the proxy does not forward, add it to the proxy's list on purpose.

## Tests

Fake the reader and feed split frames, CRLF frames and an abort mid-frame. Assert teardown ran and a second subscription did not double-deliver.
