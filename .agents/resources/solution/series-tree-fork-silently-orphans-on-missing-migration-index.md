---
name: series-tree-fork-silently-orphans-on-missing-migration-index
description: series tree canvas shows a fork as an "external base" stub instead of connecting to the real parent series, because parent resolution goes through a partial migration_id → series_id index that silently misses
tags: series, tree, canvas, fork, base_migration_id, external-base, orphan, migration-owner, index
---

## Symptom

The series page shows a series with a `base_migration_id` set as a
disconnected sub-tree hanging off a synthetic `[external base]` stub,
even though the parent series is right there in the same
`GET /series/tree` response. Baseline + two branches (one active, one
archived) end up rendering as three unrelated mini-trees; the reader
can't see the fork lineage the data actually describes.

## Root cause

The layout resolves a child series's parent series by mapping the
child's `base_migration_id` (a `MigrationResponse.id`) to a series id
through a `migration_id → series_id` index. The bug is in how that
index is built: only `head_migration.id`, `tail_migration.id`, and the
`migrations[]` array on each series contribute. When a child's
`base_migration_id` points at a migration that is present in none of
those three fields on any series (a windowed `migrations[]`, a missing
head/tail, or an id the response simply didn't include), the lookup
misses. The old `buildForest` responded to a miss by reparenting the
child to a fresh `__external-base__::<id>` root, which paints as a
dashed stub and hides the anomaly from the reader.

Two mechanisms combine to produce the failure:

1. The wire response is not guaranteed to be a complete graph — the
   `migrations[]` on a series may not cover every migration id another
   series's `base_migration_id` names.
2. The renderer's fallback silently synthesizes a new root, so the
   reader can't tell whether a fork is really external or the response
   is thin.

## Fix

Two-part:

- Move parent resolution into the domain layer
  (`src/lib/domain/migrations/series-tree-view-model.ts`), where the
  same `migration_id → series_id` index is built but a lookup miss
  produces a **structured** `TreeAnomaly { code:
  "orphan_base_migration", label: "Fork point missing", message: … }`
  instead of a synthetic root. The paint layer never sees an
  "external base" node; it sees the anomaly on the tree health chip.
- The view model also emits a `series_migrations_windowed` anomaly
  whenever a series's `head_migration` is present but not in its
  returned `migrations[]`, so a windowed response is called out at the
  source rather than reappearing as an unrelated symptom in the paint
  layer.

The `SeriesTreeAnomalyBanner` component renders every anomaly with its
own copy — per `.agents/references/principles.md` §Capability Blockers,
a `string[]` will not do; every anomaly is `{ code, label, message }`
so the UI can extend without touching a parallel copy table.

## Where it recurs

Any two-hop graph reconstruction the frontend does across a paginated
or trimmed backend response:

- Migration timeline reconstruction from a filtered
  `GET /migrations/{connection_id}` response.
- Any UI that resolves `parent_id` (chain edges) through an index built
  only from a bounded window of the parent set.
- Any client that fabricates a "missing" placeholder instead of
  surfacing the miss as domain data.

Rule of thumb: if a client-side index lookup can miss, the miss must
be reported as structured data with `{ code, label, message }`. Never
paper over with a synthetic node.
