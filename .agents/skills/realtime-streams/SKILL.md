---
name: realtime-streams
description: Add or change SSE, WebSocket, pubsub, table streaming, AI streaming or polling. Use for `src/lib/api/**/stream.ts`, `pubsub.ts`, `workspace-events.svelte.ts`, `notifications.svelte.ts`, and any `$effect` or `onMount` that opens a connection or timer.
---

# Real-time streams

Read `src/docs/api/sse-pubsub-websocket.md`. Four archive entries are about this class of bug: grep the archive for `abort`, `destroy` and `effect` before writing code.

## Every subscription has all five (C18)

1. **Scope filter**: events are checked against the active workspace and connection before they touch state. A late event from the previous workspace is dropped.
2. **Single listener**: opening twice closes the first, or is a no-op. Guard against `$effect` re-runs and remounts.
3. **Teardown**: close the reader or socket, clear timers, abort in-flight fetches, on destroy and on scope change.
4. **Bounded reconnect**: exponential backoff with a ceiling and an attempt or time limit, then a visible failed state with a manual retry.
5. **Resume without duplicates**: events carry ids or cursors; replays are deduplicated by key (M1).

## Rules

- `fetch` streaming is read through the generator in `src/lib/api/engine/stream.ts` (frame parsing, `AbortError` is a quiet end, `releaseLock` in `finally`). Reuse it; do not write a second parser.
- `onDestroy` also runs during SSR. Guard `window` and `document`, and never start a stream at construction time (C19, `svelte-ondestroy-runs-during-ssr.md`).
- An `$effect` that opens a connection returns its cleanup. It must not write the state it reads (C20, `svelte5-effect-self-reference-loop.md`).
- Thread the `AbortSignal` all the way to `fetch` (C15, `unguarded-abort-signal-plumbing.md`).
- Poll with a deadline and a visible timeout, and stop when the tab is hidden if the data is not urgent (C16).
- A WebSocket close code of 4003 is an auth failure: follow the auth table in `auth-session`, do not reconnect in a loop.
- Streaming data is bounded in memory: cap the buffer and virtualise the view (C28).

## Tests

Fake the reader and feed split frames, CRLF frames and an abort mid-frame. Assert teardown ran and a second subscription did not double-deliver.
