<script lang="ts">
  import type {
    GovernancePolicyResponse,
    MigrationResponse,
    WorkspaceRole,
  } from "#lib/api/index.ts";
  import ErrorState from "#lib/components/states/ErrorState.svelte";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { Skeleton } from "#lib/components/ui/skeleton/index.ts";
  import * as Select from "#lib/components/ui/select/index.ts";
  import { revertPaths, revertTargets } from "#lib/domain/migrations/revert.ts";
  import { presentError } from "#lib/features/errors/present.ts";
  import { createBranchTree } from "#lib/features/migrations/branches/tree.svelte.ts";
  import { timelineRows } from "#lib/features/migrations/timeline/rows.svelte.ts";
  import { m } from "#paraglide/messages.js";
  import RewindSection from "./RewindSection.svelte";
  import RollbackToSection from "./RollbackToSection.svelte";

  // The Revert page (Phase 6 task 71, D29): the target picker of applied rows on the active
  // branch, and the two paths the effective policy offers — rollback-to and rewind — each with
  // its own section, or a note saying the policy keeps it off. The write buttons inside the
  // sections are admin-only (C12); viewers can still simulate and plan, which are viewer reads.

  let {
    workspaceId,
    connectionId,
    policy,
    role,
  }: {
    workspaceId: string;
    connectionId: string;
    /** The effective policy, from the section's server load. */
    policy: GovernancePolicyResponse | null | undefined;
    /** Who is reading, from the section's server load. */
    role: WorkspaceRole | null;
  } = $props();

  const tree = createBranchTree(() => ({ workspaceId, connectionId }));
  const timeline = timelineRows(() => ({ workspaceId, connectionId, tableName: null }));

  const activeSeriesId = $derived(tree.data?.active_series_id ?? null);
  const targets = $derived(revertTargets(timeline.rows, activeSeriesId));
  const paths = $derived(revertPaths(policy));
  const isAdmin = $derived(role === "owner" || role === "admin");

  let selectedId = $state<string | null>(null);
  // The picker falls back to the first row when nothing is picked yet, or when the picked row
  // left the list (it was rolled back, or the branch changed): no effect syncs the selection,
  // the derivation below is the whole rule (C20).
  const target = $derived(targets.find((row) => row.id === selectedId) ?? targets[0] ?? null);

  const targetLabel = (row: MigrationResponse) =>
    row.label ? `${row.label} · ${row.version}` : row.version;

  function patchRows(rows: MigrationResponse[]): void {
    for (const row of rows) timeline.patch(row);
  }
</script>

<div class="grid gap-4" data-testid="revert-page">
  <div>
    <h2 class="text-lg font-semibold">{m.revert_title()}</h2>
    <p class="text-sm text-text-secondary">{m.revert_lead()}</p>
  </div>

  {#if timeline.status === "pending"}
    <div class="grid gap-2" aria-busy="true" data-testid="revert-loading">
      <Skeleton class="h-10 w-full" />
      <Skeleton class="h-40 w-full" />
    </div>
  {:else if timeline.status === "error"}
    <ErrorState
      error={presentError(timeline.error, {}, { operation: "read" })}
      onRetry={() => timeline.reload()}
    />
  {:else if !target}
    <p class="text-sm text-text-secondary" data-testid="revert-no-targets">
      {m.revert_no_targets()}
    </p>
  {:else}
    <div class="grid max-w-md gap-1.5">
      <label class="text-sm font-medium" for="revert-target">{m.revert_target_label()}</label>
      <Select.Root
        type="single"
        value={target.id}
        onValueChange={(next) => next && (selectedId = next)}
      >
        <Select.Trigger id="revert-target" data-testid="revert-target">
          {targetLabel(target)}
        </Select.Trigger>
        <Select.Content>
          {#each targets as row (row.id)}
            <Select.Item value={row.id} label={targetLabel(row)} />
          {/each}
        </Select.Content>
      </Select.Root>
    </div>

    {#if timeline.hasMore}
      <!-- The picker only lists loaded rows, and the head sits on a later page: without this,
        a recent target is unreachable (F5). -->
      <div>
        <Button
          variant="outline"
          disabled={timeline.loadingMore}
          onclick={() => timeline.loadMore()}
          data-testid="revert-load-more"
        >
          {timeline.loadingMore ? m.migrations_loading_more() : m.migrations_load_more()}
        </Button>
      </div>
    {/if}

    {#key target.id}
      {#if paths.rollbackTo}
        <RollbackToSection {workspaceId} {connectionId} {target} {isAdmin} onApplied={patchRows} />
      {:else}
        <p class="text-sm text-text-secondary" data-testid="revert-rollback-to-off">
          {m.revert_rollback_to_off()}
        </p>
      {/if}
      {#if paths.rewind}
        <RewindSection
          {workspaceId}
          {connectionId}
          {target}
          {isAdmin}
          backupFreshnessMinutes={policy?.rewind_backup_freshness_minutes ?? null}
          onApplied={patchRows}
          onReload={() => timeline.reload()}
        />
      {:else}
        <p class="text-sm text-text-secondary" data-testid="revert-rewind-off">
          {m.revert_rewind_off()}
        </p>
      {/if}
    {/key}
  {/if}
</div>
