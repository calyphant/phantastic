# Migrations Capabilities Route Plan — superseded

This file is retained as a redirect. It previously contained the capabilities/route plan and duplicated content that now lives in the single source of truth:

**See [`migrations-surface-map.md`](./migrations-surface-map.md).**

The surface map covers, in one document:

- Placement of every route in `src/docs/api/migrations.md` (page / slide-in / modal / inline / background / cross-domain / not surfaced).
- Response fields that drive UI state, mapped to their reading surface.
- Error-code recovery keyed off `MigrationFailureType` in `src/lib/api/engine/migrations.ts`.
- Surface catalog (pages, panels, modals, shared components, cross-domain integrations, background workers).
- Cross-domain save-change payload contract.
- Minimum state-module set.
- Single coverage script (`test:migrations-surface`).
- Dependency-ordered implementation steps.

Do not add content here. Update `migrations-surface-map.md` instead.
