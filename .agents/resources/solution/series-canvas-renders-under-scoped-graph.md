---
name: series-canvas-renders-under-scoped-graph
description: canvas draws only fork edges even though the wire response carries chain edges, merge arcs, and conflict edges — the paint layer is series-per-node while the wire is migration-per-node
tags: series, tree, canvas, edge-classes, chain, merge, conflict, view-model, granularity
---

## Symptom

The series page's tree looks under-informative even when the backend
data is rich. Only fork edges show; chain edges (migration.parent_id →
migration.id inside a lane), merge arcs (`merged_into_series_id`),
and the top-level `conflict_edges` array on `GET /series/tree` never
appear on the canvas. Reviewers looking at the tree to understand
what's about to be applied can't see the ordering inside a branch, the
merge history, or the conflicts between branches.

## Root cause

The paint layer was modeled at series-per-node granularity. `layout.ts`
produced one `PositionedNode` per series and one edge per
`base_migration_id`. Every richer field the wire response carried
(per-migration `parent_id`, `merged_into_series_id`,
`merged_into_migration_id`, top-level `conflict_edges`) had nowhere to
land: the layout module didn't accept those inputs, no components paint
them, and the code has no fallback to demote a "missing" render to a
recorded anomaly.

`src/docs/api/migrations-frontend-guide.md` §6.2 spells out four edge
classes the canvas is supposed to draw (chain, fork, merge, conflict),
and the render granularity that supports them (migration-per-node with
series as swim-lanes). The old renderer implemented one out of four.

## Fix

Rebuild the canvas around a derived view model:

- `src/lib/domain/migrations/series-tree-view-model.ts` —
  `toSeriesTreeViewModel(tree)` emits `lanes`, `chainEdges`,
  `forkEdges`, `mergeArcs`, `conflictEdges`, `presentSeverities`,
  `anomalies`. Pure function; no DOM, no runes, no async.
- `src/lib/components/migrations/series-tree/lane-layout.ts` —
  positions every element of the VM into oriented canvas coordinates,
  with one component per edge class (`ChainEdge`, `ForkEdge`,
  `MergeArc`, `ConflictEdge`) and one per node kind (`MigrationNode`,
  `SeriesLane`).
- Page (`.../migrations/series/+page.svelte`) derives the VM once and
  hands it to `<SeriesTreeCanvas>`; the old `treeData?.items ??
  listData` fallback is deleted (a stale list is not a substitute for
  the tree endpoint's derived data).
- `series-state.svelte.ts` now sends `limit: CANVAS_TREE_LIMIT` (500)
  on the tree call, per §6.2 of the frontend guide.
- The severity legend only shows severities that are actually present
  in the current tree; the tree health chip surfaces every anomaly with
  its structured message.

## Where it recurs

Any renderer whose input shape is richer than the model the paint
layer keeps. Especially:

- Timeline panels that receive multi-shape rows but render one shape
  ("we just show the first one").
- Diagrams built by walking a subset of a graph and treating the rest
  as decoration.
- New wire fields shipped in a backend contract that never reach the
  UI because no view model surfaces them.

Rule of thumb: when the backend adds a field, either the domain layer
consumes it and the view model exposes it (with an exhaustive switch
if it's an enum), or the field must be documented as intentionally
ignored. Silent under-scoping is a bug that compounds over releases.
