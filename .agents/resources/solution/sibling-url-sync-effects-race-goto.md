---
name: sibling-url-sync-effects-race-goto
description: Two sibling $effects each sync one URL param with its own goto; a single interaction changing both lands an intermediate URL missing a param, and the inbound effect reads the gap as a deselect
tags: svelte, runes, effect, goto, url params, searchParams, race, deep link, deselect, replaceState
---

## Symptom

First click on a migration card in the series page selects nothing — the
operate pane keeps showing "No series selected" — but clicking the same
card a second time works. In the user's words: "at first click, the
details panel shows nothing … until I reclick." No error, no failed
fetch; the selection is actively wiped, not merely delayed.

## Root cause

Two outbound sync effects, one per URL param, each firing its own
`goto` built from the then-current `$page.url`:

```svelte
$effect(() => { /* series changed → goto(url + ?series=) */ });
$effect(() => { /* migration changed → goto(url + ?migration=) */ });
```

A card click changes **both** series and migration in one handler. The
migration-only `goto` can land a URL carrying `?migration=` but no
`?series=`. A third, inbound effect treats the URL as source of truth:

```ts
if (wanted && wanted !== current) selectSeries(wanted);
else if (!wanted && current) selectSeries(null);   // ← fires on the gap
```

It reads `wanted === null` against the just-set selection and calls
`selectSeries(null)`, undoing the click. The reclick works because the
migration param is already settled by then, so only the series `goto`
fires and nothing races. The tell is "first interaction fails, repeat
succeeds" with no error anywhere — a coordination bug, not a fetch bug.

## Fix

Merge both params into a **single** outbound sync effect with a single
`goto` carrying every param it owns, so the intermediate state (one
param written, the other dropped) is unrepresentable:

```svelte
$effect(() => {
  const selected = seriesState.snapshot.selectedSeriesId;
  const migration = lanesView.snapshot.selectedMigrationId;
  const seriesParam = $page.url.searchParams.get("series");
  const migrationParam = $page.url.searchParams.get("migration");
  if (selected === seriesParam && migration === migrationParam) return;
  untrack(() => {
    const url = new URL($page.url);
    if (selected) url.searchParams.set("series", selected);
    else url.searchParams.delete("series");
    if (migration) url.searchParams.set("migration", migration);
    else url.searchParams.delete("migration");
    void goto(url, { replaceState: true, noScroll: true, keepFocus: true });
  });
});
```

Inbound effects (URL → state) stay separate — state-only writes are
idempotent via their equality guards and cannot loop. Only the
outbound `goto` side needs unifying, because `goto` is async and each
call snapshots a possibly-stale URL.

(This was the fix for the series page `?series=` + `?migration=`
pair in `migrations/series/+page.svelte`.)

## Where it recurs

Any page syncing two or more pieces of state to URL params with one
`$effect` + `goto` per param — grep for files with multiple
`searchParams.set` calls inside different effects. The pattern is safe
only while each effect's param changes in isolation; the moment one
interaction writes two params at once (card = series + migration,
row = tab + id), the sibling `goto`s race. Also check the reverse
shape: two effects where one deletes a param the other just set.
