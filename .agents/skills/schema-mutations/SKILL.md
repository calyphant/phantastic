---
name: schema-mutations
description: Build or change anything that alters a database schema or data through the console (table, column, index, constraint, import, migration apply). Use for the schema editor, `schema-mutation.svelte.ts`, `schema-epoch.svelte.ts`, `SchemaChangeStatePanel.svelte`, and any request that sends `apply_mode`.
---

# Schema mutations

Principle: the backend decides risk, conflicts, blockers, confirmations, migration identity and epochs. The client shows them and asks for the next step (C1, C17). Read `src/docs/api/schema-editor.md`, `schema-intelligence.md` and `migrations.md` first, and `plan/schema/routes.md` for the route plan.

## Flow

1. **Draft**: the user edits locally. Local state is only the draft, never risk or SQL.
2. **Preview**: ask the API for the change preview or simulation. Render exactly what it returns: generated SQL, risk, conflicts, blockers.
3. **Confirm**: show the confirmation the response names. If the response says typed confirmation or a reason is required, collect it; if it names none, do not invent one.
4. **Apply**: send the request with an idempotency key (`src/lib/utils/idempotency.ts`) and the `apply_mode` the backend allows. Never send the legacy `save_as_migration` field (C4).
5. **Settle**: follow the returned status. Poll with a bound (C16), then refresh the epoch (`schema-epoch.svelte.ts`) and invalidate the affected queries.

## Rules

- A stale epoch means the preview is stale. Re-preview; never apply across an epoch change.
- Blockers are objects with `code` and `label` (A8). Render every one with its reason. An unknown status gets the typed fallback blocker, not silence (A6).
- Disable the apply control for read-only roles, active locks and backend blockers, and say why (C12, C24).
- One submit at a time. The control is disabled while a flight runs, and the flight takes an `AbortSignal` that reaches `fetch` (C15).
- Validate input at the boundary and return structured errors. Never send data the client already knows is invalid (A17).
- Destructive changes (drop, truncate, type narrowing) use the confirmation text from the backend response, not a client string.
- Never rewrite user SQL silently. If the client changes it, show the changed text before sending (C9).

## Review questions

Where could the client have decided something the response should decide? What happens on 409 (stale epoch), 422 (validation) and 429? Is the idempotency key stable across a double click?
