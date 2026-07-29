<script lang="ts">
  import type { MigrationConflict, MigrationConflictStrategy } from "$lib/api/types";
  import type { createMigrationDetailState } from "$lib/stores/migrations/detail.svelte";
  import MigrationApplyBlockerPanel from "./MigrationApplyBlockerPanel.svelte";

  type DetailState = ReturnType<typeof createMigrationDetailState>;

  let {
    state: detailState,
    migrationId,
    conflicts = [],
    canResolve = true,
    staleProjection = false,
    onSplit = undefined,
    onApplyRename = undefined,
  }: {
    state: DetailState;
    migrationId: string;
    conflicts?: MigrationConflict[];
    canResolve?: boolean;
    staleProjection?: boolean;
    onSplit?: (() => Promise<void> | void) | undefined;
    onApplyRename?: ((index: number) => Promise<void> | void) | undefined;
  } = $props();

  let strategy = $state<MigrationConflictStrategy>("rebase");
  let splitLabel = $state("Split migration");
  let splitIndexes = $state("0");
  let actionMessage = $state("");
  const diff = $derived(detailState.conflictDiff.data);
  const renameSuggestions = $derived(detailState.renameSuggestions.data?.suggestions ?? []);
  const stale = $derived(staleProjection || diff?.projection_complete === false);

  function parsedSplitIndexes(): number[] {
    return splitIndexes
      .split(",")
      .map((item) => Number.parseInt(item.trim(), 10))
      .filter((item) => Number.isInteger(item) && item >= 0);
  }

  async function resolve() {
    if (!canResolve || stale || !migrationId) return;
    const result = await detailState.resolveConflict(strategy);
    actionMessage = result
      ? "Conflict resolution saved. Refreshing migration detail…"
      : "Conflict resolution was blocked.";
  }

  async function split() {
    const indexes = parsedSplitIndexes();
    if (!canResolve || stale || indexes.length === 0) return;
    const result = await detailState.splitConflict([
      { label: splitLabel.trim() || "Split migration", statement_indexes: indexes },
    ]);
    if (result) await onSplit?.();
    actionMessage = result
      ? `${result.migrations.length} split migrations created.`
      : "Split was blocked.";
  }

  async function applyRename(index: number) {
    if (!canResolve || stale) return;
    const result = await detailState.resolveConflict("convert_to_rename", index);
    if (result) await onApplyRename?.(index);
    actionMessage = result ? "Rename suggestion applied." : "Rename suggestion was blocked.";
  }
</script>

<section class="conflicts" aria-labelledby="conflict-title">
  <h3 id="conflict-title">Migration conflicts</h3>
  {#if stale}<p class="warn" role="alert">
      Projection is stale or partial. Refresh conflict diff before resolving.
    </p>{/if}
  {#if !canResolve}<p role="alert">
      You do not have permission to resolve migration conflicts.
    </p>{/if}

  {#if conflicts.length === 0}
    <p>No conflicts are currently reported.</p>
  {:else}
    <ul aria-label="Migration conflict list">
      {#each conflicts as conflict (conflict.migration_id + conflict.code)}
        <li><strong>{conflict.severity}</strong> {conflict.message}</li>
      {/each}
    </ul>
  {/if}

  <div class="conflicts__actions">
    <button
      type="button"
      onclick={() => detailState.loadConflictDiff()}
      disabled={detailState.conflictDiff.status === "loading"}
    >
      {detailState.conflictDiff.status === "loading" ? "Loading diff…" : "Load diff"}
    </button>
    <button
      type="button"
      onclick={() => detailState.explainConflicts()}
      disabled={detailState.explanation.status === "loading"}
    >
      {detailState.explanation.status === "loading" ? "Explaining…" : "Explain conflict"}
    </button>
    <button
      type="button"
      onclick={() => detailState.suggestRenameResolution()}
      disabled={detailState.renameSuggestions.status === "loading"}
    >
      {detailState.renameSuggestions.status === "loading" ? "Finding renames…" : "Suggest rename"}
    </button>
  </div>

  {#if diff}
    <div class="conflicts__diff" role="status">
      <strong>{diff.projection_complete ? "Projection complete" : "Partial projection"}</strong>
      <p>
        {diff.recommended_actions.length} recommended actions · {diff.unsupported_sql_fragments
          .length} unsupported SQL fragments
      </p>
    </div>
  {:else if detailState.conflictDiff.status === "error"}
    <p role="alert">{detailState.conflictDiff.error?.recovery.message}</p>
  {/if}

  {#if detailState.explanation.data}
    <article class="conflicts__explain">
      <h4>AI explanation</h4>
      <p>{detailState.explanation.data.advisory.summary}</p>
      <p>{detailState.explanation.data.advisory.recommended_resolution}</p>
    </article>
  {:else if detailState.explanation.status === "error"}
    <p role="status">AI explanation is unavailable; manual resolution remains available.</p>
  {/if}

  <label for="conflict-strategy">Resolution strategy</label>
  <select id="conflict-strategy" bind:value={strategy} disabled={!canResolve || stale}>
    <option value="rebase">Rebase</option>
    <option value="skip">Skip</option>
    <option value="squash">Squash</option>
    <option value="split">Split</option>
    <option value="convert_to_rename">Convert to rename</option>
  </select>
  <button type="button" onclick={resolve} disabled={!canResolve || stale || !migrationId}
    >Resolve</button
  >

  <div class="split" aria-label="Split migration controls">
    <label for="split-label">Split label</label>
    <input id="split-label" bind:value={splitLabel} disabled={!canResolve || stale} />
    <label for="split-indexes">Statement indexes</label>
    <input id="split-indexes" bind:value={splitIndexes} disabled={!canResolve || stale} />
    <button
      type="button"
      onclick={split}
      disabled={!canResolve || stale || parsedSplitIndexes().length === 0}>Split migration</button
    >
  </div>

  {#if renameSuggestions.length}
    <ul aria-label="Rename suggestions">
      {#each renameSuggestions as suggestion, index (`${suggestion.object_type}:${suggestion.old_name}:${suggestion.new_name}`)}
        <li>
          {suggestion.old_name} → {suggestion.new_name}
          <button type="button" onclick={() => applyRename(index)} disabled={!canResolve || stale}
            >Apply</button
          >
        </li>
      {/each}
    </ul>
  {/if}

  {#if actionMessage}<p role="status">{actionMessage}</p>{/if}
  <MigrationApplyBlockerPanel
    blocker={detailState.blocker}
    recovery={detailState.conflictDiff.error?.recovery}
  />
</section>

<style>
  .conflicts {
    display: grid;
    gap: 0.65rem;
    border: 1px solid #dbe3ef;
    border-radius: 1rem;
    padding: 1rem;
  }
  .conflicts__actions,
  .split {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    align-items: end;
  }
  h3,
  h4,
  p,
  ul {
    margin: 0;
  }
  ul {
    padding-left: 1.2rem;
  }
  .warn {
    color: #9a3412;
  }
  .conflicts__diff,
  .conflicts__explain {
    border: 1px solid #e2e8f0;
    border-radius: 0.75rem;
    padding: 0.75rem;
    background: #f8fafc;
  }
  select,
  input,
  button {
    border: 1px solid #cbd5e1;
    border-radius: 0.65rem;
    padding: 0.5rem 0.7rem;
    background: white;
  }
</style>
