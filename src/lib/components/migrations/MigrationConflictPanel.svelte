<script lang="ts">
  import type { MigrationConflict } from "$lib/api/types";
  import type { createMigrationDetailState } from "$lib/stores/migrations/detail.svelte";
  import MigrationApplyBlockerPanel from "./MigrationApplyBlockerPanel.svelte";
  type DetailState = ReturnType<typeof createMigrationDetailState>;
  let {
    state: detailState,
    migrationId,
    conflicts = [],
    canResolve = true,
    staleProjection = false,
    onResolve,
    onSplit,
    onApplyRename,
  }: {
    state: DetailState;
    migrationId: string;
    conflicts?: MigrationConflict[];
    canResolve?: boolean;
    staleProjection?: boolean;
    onResolve: (strategy: string) => Promise<void> | void;
    onSplit: () => Promise<void> | void;
    onApplyRename: (index: number) => Promise<void> | void;
  } = $props();
  let strategy = $state("rebase");
</script>

<section class="conflicts" aria-labelledby="conflict-title">
  <h3 id="conflict-title">Migration conflicts</h3>
  {#if staleProjection}<p class="warn" role="alert">
      Projection is stale. Refresh conflict diff before resolving.
    </p>{/if}
  {#if conflicts.length === 0}<p>No conflicts are currently reported.</p>{:else}<ul>
      {#each conflicts as conflict}<li>
          <strong>{conflict.severity}</strong>
          {conflict.message}
        </li>{/each}
    </ul>{/if}
  <button
    type="button"
    onclick={() => detailState.loadConflictDiff()}
    disabled={detailState.conflictDiff.status === "loading"}>Load diff</button
  >
  <button
    type="button"
    onclick={() => detailState.explainConflicts()}
    disabled={detailState.explanation.status === "loading"}>Explain conflict</button
  >
  {#if detailState.explanation.data}<p>
      {detailState.explanation.data.advisory.summary}
    </p>{:else if detailState.explanation.status === "error"}<p role="status">
      AI explanation is unavailable; manual resolution remains available.
    </p>{/if}
  <label for="conflict-strategy">Resolution strategy</label><select
    id="conflict-strategy"
    bind:value={strategy}
    disabled={!canResolve || staleProjection}
    ><option value="rebase">Rebase</option><option value="skip">Skip</option><option value="split"
      >Split</option
    ><option value="convert_to_rename">Convert to rename</option></select
  >
  <button
    type="button"
    onclick={() => onResolve(strategy)}
    disabled={!canResolve || staleProjection || !migrationId}>Resolve</button
  >
  <button type="button" onclick={onSplit} disabled={!canResolve || staleProjection}
    >Split migration</button
  >
  <button
    type="button"
    onclick={() => detailState.suggestRenameResolution()}
    disabled={detailState.renameSuggestions.status === "loading"}>Suggest rename</button
  >
  {#if detailState.renameSuggestions.data}<ul>
      {#each detailState.renameSuggestions.data.suggestions as suggestion, index}<li>
          {suggestion.old_name} → {suggestion.new_name}
          <button type="button" onclick={() => onApplyRename(index)} disabled={!canResolve}
            >Apply</button
          >
        </li>{/each}
    </ul>{/if}
  <MigrationApplyBlockerPanel recovery={detailState.conflictDiff.error?.recovery} />
</section>

<style>
  .conflicts {
    display: grid;
    gap: 0.65rem;
    border: 1px solid #dbe3ef;
    border-radius: 1rem;
    padding: 1rem;
  }
  h3,
  p {
    margin: 0;
  }
  .warn {
    color: #9a3412;
  }
  select,
  button {
    border: 1px solid #cbd5e1;
    border-radius: 0.65rem;
    padding: 0.5rem 0.7rem;
    background: white;
  }
</style>
