---
name: external-abort-leaves-controller-busy
description: cancelling a query or explain via an external AbortSignal leaves the runner stuck in "running" or "loading" forever → abort handler returned early without resetting state
tags: AbortSignal, abort, AbortController, running, loading, stuck, QueryRunner, ExplainRunner
---

## Symptom

After closing a confirmation dialog, switching connections, or navigating away while a request is in flight, a controller (`QueryRunner`, `ExplainRunner`) stays stuck in `{ kind: "running" }` or `{ kind: "loading" }` so buttons stay disabled and no new request can run.

## Root cause

The runner checks `if (signal.aborted) return;` (in both post-response and `catch` paths) when an abort comes from an external `AbortSignal` rather than its own `abort()` method. Because the runner's `abort()` was never called, `this.state` never transitioned back to `{ kind: "idle" }`.

## Fix

When handling an abort while this call still owns the active controller (`this.#controller === controller`) and the state is still busy (`"running"` / `"loading"`), reset `this.state = { kind: "idle" }` before returning. Link any caller-supplied `AbortSignal` to the internal `AbortController` and remove the abort listener in `finally`.

## Where it recurs

- `src/lib/features/sql-editor/run.svelte.ts` (`QueryRunner`)
- `src/lib/features/sql-editor/explain.svelte.ts` (`ExplainRunner`)
- `src/lib/features/ai/stream.svelte.ts` (`AiStreamRunner`)
- Any class holding an internal `#controller` alongside a reactive busy state that accepts an external `AbortSignal`.
