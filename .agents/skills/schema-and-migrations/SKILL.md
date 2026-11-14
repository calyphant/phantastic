---
name: schema-and-migrations
description: Build or change anything that alters a database schema or its data through the console (schema editor, import, restore, migrations, series, approvals, environments, promotion, apply windows, simulation, the series tree canvas, any request that sends `apply_mode`). Use before writing code in those areas.
---

# Schema and migrations

Principle: the backend decides risk, conflicts, blockers, confirmations, migration identity and epochs. The client shows them and asks for the next step (C1, C17). Read `schema-editor.md`, `schema-intelligence.md`, `migrations.md` and `migrations-frontend-guide.md` in `src/docs/api/` first, then the archive entries tagged series or canvas.

## Flow

1. **Draft**: the user edits locally. Local state is the draft only, never risk or SQL.
2. **Preview**: ask the API for the change preview or simulation. Render exactly what it returns: generated SQL, risk, conflicts, blockers.
3. **Confirm**: show the confirmation the response names. If it requires typed confirmation or a reason, collect it. If it names none, do not invent one (C39).
4. **Apply**: send the request with one idempotency key per submission and the `apply_mode` the backend allows (C49). Never send the legacy `save_as_migration` field (C4).
5. **Settle**: follow the returned status. Poll with a bound (C16), then refresh the schema epoch and invalidate the affected queries.

## Layers (A2 to A4)

| Layer | Holds |
| --- | --- |
| Transport (`src/lib/api`) | requests and typed responses, no policy |
| Domain | status to capability mapping, blockers, error treatment |
| State | one rune module per surface (modal, poller, timeline), with a test beside it |
| View | rendering and copy |

## Rules

- A stale epoch means the preview is stale. Re-preview. Never apply across an epoch change (C44).
- Blockers are objects with `code` and `label` (A8). Render every one with its reason. An unknown status gets the typed fallback blocker, not silence. Status mappings are exhaustive, so a new backend status fails the type check (A6).
- Apply order, approval state, locks and apply windows come from the API as blockers and are shown with their expiry. The UI never recomputes them (C45). Copy for a blocker lives in the view model, the explanation in the domain layer (A11).
- Disable apply for read-only roles, active locks and backend blockers, and say why (C12, C24).
- One submit at a time. The control is disabled while a flight runs, and the flight takes an `AbortSignal` that reaches `fetch` (C15).
- Validate input at the boundary and never send what the client already knows is invalid (A17).
- Destructive changes (drop, truncate, type narrowing) use the confirmation text from the response, not a client string.
- Never rewrite user SQL silently. If the client changes it, show the changed text before sending.
- Every path to a target database shows the same gates as the API: role, scope, writability, confirmation (C40). A non-read statement carries the confirmation token for the exact SQL shown, and editing the SQL discards it (C41).
- Facts Calyphant could not read render as unknown (C43). SQL the backend could not classify renders as risky (C48).
- Restore is refused up front when the role cannot write, with a visible record of a failed one (C46).

## Series tree

- The tree draws what the wire says. The wire is migration-per-node and the canvas is series-per-node: do not drop chain, merge or conflict edges, and do not invent a root when a parent lookup misses (`series-canvas-renders-under-scoped-graph`, `series-tree-fork-silently-orphans-on-missing-migration-index`).
- A modal that owns a flight (apply, promote, approve) guards its single `onclose` and plumbs the running state outward (`modal-close-aborts-embedded-async-flight`).
- Pollers have a bound, an abort on destroy and a visible timeout (C16, C18).
- Deep links into a modal or a window state keep working. When a route changes, change the redirect table and its e2e test in the same commit.
- Timestamps go through the shared formatter (C26).

## Done when

Every status has a rendered state, every blocker shows its reason, the double click sends one request with one key, and the state module has a test beside it.

## Review questions

Where could the client have decided something the response should decide? What happens on 409 (stale epoch), 422 (validation) and 429? Is the idempotency key stable across a double click?
