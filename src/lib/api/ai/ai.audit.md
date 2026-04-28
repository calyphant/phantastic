# AI API Flow Audit (`ai/ai.ts` vs backend contract)

Date: 2026-04-23

## Scope

Compared frontend `AiApi` methods in `src/lib/api/ai/ai.ts` against backend contract sections:
- `GET /ai/status`
- `GET /ai/quota`
- `POST /ai/{connection_id}/sql` (SSE)
- `POST /ai/{connection_id}/explain` (SSE)
- `POST /ai/{connection_id}/optimize` (JSON)
- SSE general contract (headers, frame types, done/error handling)

## What matches

1. **Endpoint paths**
   - Frontend paths match backend route shapes for all AI methods.

2. **Core request bodies**
   - `generateSql` sends `natural_language` and optional `use_thinking_model`.
   - `explain` and `optimize` send `sql` and optional `use_thinking_model`.

3. **SSE plumbing availability**
   - `generateSql` and `explain` return raw `Response`, which allows streaming via `ReadableStream` and `readSseStream`.

4. **Structured optimize response**
   - `optimize` typed response aligns with backend `suggestions + model_used` shape.

## Gaps / risks for optimal information flow

1. **No typed AI-specific stream contract at call site**
   - `generateSql`/`explain` return `Response` but do not enforce/verify SSE response headers (`Content-Type: text/event-stream`, `X-Accel-Buffering: no`, etc.).
   - Risk: silent fallback to non-streaming/proxied behavior without explicit frontend warning.

2. **No first-class handling of AI quota/rate-limit metadata**
   - Backend promises 429 with remaining count for quota exhaustion.
   - `requestRaw` callers must manually parse error JSON and headers; no helper in `AiApi` for normalized warning/info states.

3. **No explicit mapping for non-2xx in streaming endpoints**
   - For `/sql` and `/explain`, server can return regular HTTP errors (400/429/503) before stream starts, or SSE `type:error` during stream.
   - Current `AiApi` method signatures do not encode this dual-path behavior, making UI-level handling easy to miss.

4. **SSE parser lacks defensive JSON parse guard**
   - `readSseStream` calls `JSON.parse` directly for each frame.
   - Any malformed frame throws and aborts stream consumption in caller unless wrapped externally.

5. **No explicit “completion required” guardrails in API surface**
   - Backend contract requires consuming until `done` or `error` event.
   - `AiApi` methods do not include utility wrappers to enforce lifecycle invariants (e.g., emit terminal state, timeout, cancellation telemetry).

## Recommendations

1. Add `aiStream()` helper in `AiApi` to:
   - validate SSE response headers;
   - normalize pre-stream HTTP errors into `ApiFailure`;
   - return an async iterator of strongly typed AI stream events.

2. Add `AiStreamResult` type with explicit terminals:
   - `chunk`, `done`, `error`; plus transport/parse error envelope.

3. Extend `readSseStream` with safe parse behavior:
   - catch JSON parse errors and emit structured `{ type: "error", error: "Malformed SSE frame" }`.

4. Introduce optional callbacks/telemetry hooks in `AiApi` streaming methods:
   - `onStart(meta)`, `onChunk`, `onDone`, `onError`, `onAbort`.

5. Add an AI integration test matrix:
   - 200 SSE happy path (`chunk* -> done`)
   - SSE error frame (`error`)
   - HTTP 400/429/503 pre-stream
   - malformed frame resilience
   - abort/cancel behavior

## Verdict (current state)

- **Contract alignment:** Good for route and payload basics.
- **Information-flow maturity:** Medium.
- **Production robustness for “even whispers” observability:** Needs improvement in stream/error normalization and lifecycle enforcement.
