---
name: migrations-ux
description: Work on migrations, series, approvals, environments, promotion, apply windows, simulation inspect and the series tree canvas. Use for `src/lib/stores/migrations/*`, `src/lib/domain/migrations`, `src/lib/components/migrations/*`, and routes under `w/[workspaceSlug]` that show migrations.
---

# Migrations UX

Read `src/docs/api/migrations.md` and `migrations-frontend-guide.md`, then `plan/migrations/` for the route and blueprint docs, then the archive entries tagged series or canvas.

## Layers (A2 to A4)

| Layer | Where | Holds |
| --- | --- | --- |
| Transport | `src/lib/api/engine/migrations.ts` | requests and typed responses, no policy |
| Domain | `src/lib/domain/migrations`, `src/lib/utils/migrations-error-treatment.ts`, `schema-lifecycle.ts` | status to capability mapping, blockers, error treatment |
| State | `src/lib/stores/migrations/*.svelte.ts` | one state module per surface (modal, poller, timeline) |
| View | `src/lib/components/migrations/*` and routes | rendering and copy |

## Rules

- Status mappings are exhaustive, with a typed `unknown_backend_status` fallback (A6). A new backend status must fail the type check.
- Apply order, approval state and apply windows come from the API as blockers (A8). The UI never recomputes them. Copy for a blocker lives in the view model, the explanation in the domain layer (A11).
- The series tree draws what the wire says. The wire is migration-per-node and the canvas is series-per-node: do not drop chain, merge or conflict edges, and do not invent a root when a parent lookup misses. See `series-canvas-renders-under-scoped-graph.md` and `series-tree-fork-silently-orphans-on-missing-migration-index.md`.
- A modal that owns a flight (apply, promote, approve) guards its single `onclose` and plumbs the running state outward (`modal-close-aborts-embedded-async-flight.md`).
- Pollers (`apply-status-poller.svelte.ts`) have a bound, an abort on destroy and a visible timeout (C16, C18).
- Deep links into a modal or a window state (`scripts/check-outside-apply-window-deep-link.mjs`, `check-pending-change-banner-links.mjs`) keep working: when a route changes, those scripts change in the same commit.
- Timestamps go through the shared formatter (C26).

## Done when

Every status has a rendered state, every blocker shows its reason, the deep-link scripts pass, and the store has a test beside it (`*-state.test.ts`).
