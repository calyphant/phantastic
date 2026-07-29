<script lang="ts">
  import type { createMigrationSeriesState } from "$lib/stores/migrations/series.svelte";
  type SeriesState = ReturnType<typeof createMigrationSeriesState>;
  let {
    state: seriesState,
    optional = true,
    disabled = false,
    onRefreshRequired = undefined,
  }: {
    state: SeriesState;
    optional?: boolean;
    disabled?: boolean;
    onRefreshRequired?: (() => void) | undefined;
  } = $props();
  const selected = $derived(
    seriesState.list.data?.find((s) => s.id === seriesState.selectedSeriesId) ?? null
  );
  const active = $derived(
    seriesState.list.data?.find((s) => s.id === seriesState.activeSeriesId) ?? null
  );
  const stale = $derived(seriesState.list.status === "idle" || seriesState.list.status === "error");
</script>

<section class="series-selector" aria-labelledby="series-selector-title">
  <div class="head">
    <div>
      <h3 id="series-selector-title">Migration series</h3>
      <p>Active: {active?.name ?? "Unknown"}</p>
    </div>
    <button
      type="button"
      onclick={() => seriesState.load()}
      disabled={disabled || seriesState.list.status === "loading"}>Refresh</button
    >
  </div>
  {#if stale}<p class="warn" role="alert">
      Refresh series before submitting so active-series state is backend-authoritative.
    </p>{/if}
  {#if seriesState.list.status === "loading"}<p>
      Loading series…
    </p>{:else if seriesState.list.status === "empty"}<p>
      No migration series exist yet.
    </p>{:else if seriesState.list.status === "error"}<p role="alert">
      {seriesState.list.error?.recovery.message ?? "Couldn't load series."}
    </p>{:else}
    <label for="migration-series-select">Target series</label>
    <select
      id="migration-series-select"
      {disabled}
      value={seriesState.selectedSeriesId ?? ""}
      onchange={(event) => seriesState.select(event.currentTarget.value || null)}
    >
      {#if optional}<option value="">Use active series</option>{/if}
      {#each seriesState.list.data ?? [] as series (series.id)}
        <option value={series.id}
          >{series.name}{series.status !== "active" ? ` (${series.status}, read-only)` : ""}</option
        >
      {/each}
    </select>
    {#if selected?.status !== "active"}<p class="warn" role="status">
        Selected series is archived/read-only. Create against an active series.
      </p>{/if}
  {/if}
  {#if stale}<button type="button" onclick={() => onRefreshRequired?.()}
      >Explain refresh requirement</button
    >{/if}
</section>

<style>
  .series-selector {
    display: grid;
    gap: 0.75rem;
    border: 1px solid #dbe3ef;
    border-radius: 1rem;
    padding: 1rem;
  }
  .head {
    display: flex;
    justify-content: space-between;
    gap: 1rem;
    align-items: start;
  }
  h3,
  p {
    margin: 0;
  }
  label {
    font-weight: 650;
  }
  select,
  button {
    border: 1px solid #cbd5e1;
    border-radius: 0.65rem;
    padding: 0.5rem 0.7rem;
    background: white;
  }
  .warn {
    color: #9a3412;
  }
</style>
