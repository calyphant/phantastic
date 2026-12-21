<script lang="ts">
  import { createQuery, useQueryClient } from "@tanstack/svelte-query";
  import CircleCheckIcon from "@lucide/svelte/icons/circle-check";
  import {
    browserClient,
    compareSeries,
    getMergeConflicts,
    mergeSeries,
    migrationRefusal,
    newIdempotencyKey,
    rebaseSeries,
    workspace,
    type MergeConflictResolution,
    type MigrationSeriesCompareResponse,
    type MigrationSeriesOperationResponse,
    type WorkspaceRole,
  } from "#lib/api/index.ts";
  import AsyncView from "#lib/components/async-view/AsyncView.svelte";
  import RiskBadge from "#lib/components/badges/RiskBadge.svelte";
  import StatusBadge from "#lib/components/badges/StatusBadge.svelte";
  import { TONE_CLASS } from "#lib/components/badges/tone.ts";
  import EmptyState from "#lib/components/states/EmptyState.svelte";
  import ErrorState from "#lib/components/states/ErrorState.svelte";
  import * as Alert from "#lib/components/ui/alert/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import { Label } from "#lib/components/ui/label/index.ts";
  import * as Select from "#lib/components/ui/select/index.ts";
  import { Skeleton } from "#lib/components/ui/skeleton/index.ts";
  import { Textarea } from "#lib/components/ui/textarea/index.ts";
  import {
    conflictSeverityEntry,
    overlapSeverityEntry,
    resolutionStrategyLabel,
    type ResolutionStrategy,
  } from "#lib/domain/migrations/compare.ts";
  import { errorText, presentError } from "#lib/features/errors/present.ts";
  import { createBranchTree } from "#lib/features/migrations/branches/tree.svelte.ts";
  import { migrationsKeys } from "#lib/features/migrations/keys.ts";
  import { createIntentMutation } from "#lib/features/query/intent-mutation.svelte.ts";
  import { pathOf } from "#lib/features/shell/routes.ts";
  import { cn } from "#lib/utils.ts";
  import { m } from "#paraglide/messages.js";

  // The branch compare view (Phase 6 task 61, D25): what differs between two branches, the
  // merge conflicts with a resolution each, and Rebase and Merge for an admin. The compare read
  // decides the page; the merge-conflicts read decides whether merging is open at all. Neither
  // read is fired until two different branches are named. Deliberately not rendered:
  // `projected_validation`, `projection_uncertainty` and `conflict_severity_summary` — the
  // merge readiness the page shows is `merge_status` with the conflicts themselves.

  const BRANCHES_ROUTE = "/w/[workspaceId]/c/[connectionId]/migrations/branches";

  interface ResolutionDraft {
    strategy: ResolutionStrategy | "custom_sql" | "";
    sql: string;
    rename: string;
  }

  interface Props {
    workspaceId: string;
    connectionId: string;
    sourceId: string | null;
    targetId: string | null;
    role: WorkspaceRole | null;
  }

  const { workspaceId, connectionId, sourceId, targetId, role }: Props = $props();

  const scope = $derived(workspace(workspaceId));
  const isAdmin = $derived(role === "owner" || role === "admin");
  const sameBranch = $derived(sourceId !== null && sourceId === targetId);
  const canCompare = $derived(sourceId !== null && targetId !== null && !sameBranch);

  const queryClient = useQueryClient();
  const tree = createBranchTree(() => ({ workspaceId, connectionId }));

  const compare = createQuery(() => ({
    queryKey: migrationsKeys.compare(scope, connectionId, sourceId ?? "", targetId ?? ""),
    queryFn: ({ signal }: { signal: AbortSignal }): Promise<MigrationSeriesCompareResponse> =>
      compareSeries(browserClient(scope), connectionId, sourceId ?? "", targetId ?? "", signal),
    enabled: canCompare,
  }));

  const conflicts = createQuery(() => ({
    queryKey: migrationsKeys.mergeConflicts(scope, connectionId, sourceId ?? "", targetId ?? ""),
    queryFn: ({ signal }: { signal: AbortSignal }) =>
      getMergeConflicts(browserClient(scope), connectionId, sourceId ?? "", targetId ?? "", signal),
    enabled: canCompare,
  }));

  const seriesName = (id: string): string =>
    tree.data?.items.find((series) => series.id === id)?.name ?? id;
  const sourceName = $derived(sourceId === null ? "" : seriesName(sourceId));
  const targetName = $derived(targetId === null ? "" : seriesName(targetId));
  const targetMigrations = $derived(
    targetId === null
      ? []
      : (tree.data?.items.find((series) => series.id === targetId)?.migrations ?? [])
  );
  const backHref = $derived(pathOf(BRANCHES_ROUTE, { workspaceId, connectionId }));

  /** The versions of a migration list, as one readable string. */
  const versions = (refs: readonly { version: string }[]): string =>
    refs.map((ref) => ref.version).join(", ");

  let resolutions = $state<Record<string, ResolutionDraft>>({});
  const draftFor = (id: string): ResolutionDraft =>
    resolutions[id] ?? { strategy: "", sql: "", rename: "" };
  const setDraft = (id: string, patch: Partial<ResolutionDraft>): void => {
    resolutions = { ...resolutions, [id]: { ...draftFor(id), ...patch } };
  };
  const resolutionComplete = (conflictId: string): boolean => {
    const draft = draftFor(conflictId);
    if (draft.strategy === "") return false;
    if (draft.strategy === "custom_sql" && draft.sql.trim() === "") return false;
    if (draft.strategy === "rename" && draft.rename.trim() === "") return false;
    return true;
  };

  let mode = $state<"move" | "squash">("move");
  let squashLabel = $state("");
  let rebaseTargetId = $state("");
  let mergeError = $state<string | null>(null);
  let rebaseError = $state<string | null>(null);
  let mergeResult = $state<MigrationSeriesOperationResponse | null>(null);
  let rebaseResult = $state<MigrationSeriesOperationResponse | null>(null);

  const refreshAfterOperation = (): void => {
    void queryClient.invalidateQueries({
      queryKey: migrationsKeys.tree(scope, connectionId),
    });
    void queryClient.invalidateQueries({
      queryKey: migrationsKeys.compare(scope, connectionId, sourceId ?? "", targetId ?? ""),
    });
    void queryClient.invalidateQueries({
      queryKey: migrationsKeys.mergeConflicts(scope, connectionId, sourceId ?? "", targetId ?? ""),
    });
  };

  const mergeMutation = createIntentMutation(
    async (vars: { mode: "move" | "squash"; squashLabel: string }, intent) => {
      const picked: MergeConflictResolution[] = [];
      for (const conflict of conflicts.data?.conflicts ?? []) {
        const draft = draftFor(conflict.conflict_id);
        // The Merge button stays disabled until every conflict has a resolution, so an empty
        // strategy here is a state the UI cannot reach; it is skipped, never guessed.
        if (draft.strategy === "") continue;
        picked.push({
          conflict_id: conflict.conflict_id,
          strategy: draft.strategy,
          custom_sql: draft.strategy === "custom_sql" ? draft.sql.trim() : undefined,
          target_object_rename: draft.strategy === "rename" ? draft.rename.trim() : undefined,
        });
      }
      return mergeSeries(browserClient(scope), connectionId, sourceId ?? "", {
        target_series_id: targetId ?? "",
        mode: vars.mode,
        squash_label: vars.mode === "squash" ? vars.squashLabel.trim() : undefined,
        idempotency_key: intent.idempotencyKey ?? newIdempotencyKey(),
        resolutions: picked.length > 0 ? picked : undefined,
      });
    },
    {
      idempotent: true,
      onSuccess: (data) => {
        mergeResult = data;
        rebaseResult = null;
        mergeError = null;
        refreshAfterOperation();
      },
    }
  );

  const rebaseMutation = createIntentMutation(
    async (vars: { targetMigrationId: string | null }, intent) =>
      rebaseSeries(browserClient(scope), connectionId, sourceId ?? "", {
        target_series_id: targetId ?? "",
        target_migration_id: vars.targetMigrationId,
        idempotency_key: intent.idempotencyKey ?? newIdempotencyKey(),
      }),
    {
      idempotent: true,
      onSuccess: (data) => {
        rebaseResult = data;
        mergeResult = null;
        rebaseError = null;
        refreshAfterOperation();
      },
    }
  );

  const mutationError = (failure: unknown): string =>
    migrationRefusal(failure)?.message ??
    errorText(presentError(failure, {}, { operation: "mutation", fields: [] }));

  async function submitMerge(): Promise<void> {
    mergeError = null;
    try {
      await mergeMutation.submit({ mode, squashLabel });
    } catch (failure) {
      mergeError = mutationError(failure);
    }
  }

  async function submitRebase(): Promise<void> {
    rebaseError = null;
    try {
      await rebaseMutation.submit({
        targetMigrationId: rebaseTargetId === "" ? null : rebaseTargetId,
      });
    } catch (failure) {
      rebaseError = mutationError(failure);
    }
  }

  const conflictsReady = $derived(conflicts.status === "success");
  const canMerge = $derived(conflicts.data?.can_merge === true);
  const allResolved = $derived(
    (conflicts.data?.conflicts ?? []).every((conflict) => resolutionComplete(conflict.conflict_id))
  );
  const squashLabelValid = $derived(mode !== "squash" || squashLabel.trim().length > 0);
  const mergeDisabled = $derived(
    !isAdmin ||
      !conflictsReady ||
      !canMerge ||
      !allResolved ||
      !squashLabelValid ||
      mergeMutation.pending
  );
  const mergeReason = $derived(
    !conflictsReady
      ? null
      : !canMerge
        ? m.branches_compare_merge_blocked_note()
        : !allResolved
          ? m.branches_compare_merge_needs_resolutions()
          : !squashLabelValid
            ? m.branches_compare_merge_needs_label()
            : null
  );
</script>

<div class="grid gap-6" data-testid="branches-compare">
  <div class="grid gap-1">
    <h2 class="text-xl font-semibold">{m.branches_compare_title()}</h2>
    <p class="text-sm text-text-secondary">{m.branches_compare_description()}</p>
    <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- pathOf localises it -->
    <a href={backHref} class="text-sm text-text-secondary underline underline-offset-4">
      {m.branches_compare_back()}
    </a>
  </div>

  {#if sourceId === null || targetId === null}
    <EmptyState
      title={m.branches_compare_empty_title()}
      description={m.branches_compare_empty_text()}
    />
  {:else if sameBranch}
    <EmptyState
      title={m.branches_compare_same_title()}
      description={m.branches_compare_same_text()}
    />
  {:else}
    <AsyncView query={compare}>
      {#snippet success(data)}
        <div class="flex flex-wrap items-center gap-3" data-testid="branches-compare-header">
          <span class="font-mono text-sm">{sourceName}</span>
          <span aria-hidden="true">→</span>
          <span class="font-mono text-sm">{targetName}</span>
          <StatusBadge kind="merge" value={data.merge_status} />
        </div>

        {#if mergeResult}
          <Alert.Root data-testid="branches-compare-merge-result">
            <CircleCheckIcon aria-hidden="true" />
            <Alert.Title>
              {mergeResult.squashed_migration_id
                ? m.branches_compare_merge_squashed({ id: mergeResult.squashed_migration_id })
                : m.branches_compare_merge_done({
                    count: mergeResult.moved_migration_ids?.length ?? 0,
                  })}
            </Alert.Title>
            {#if (mergeResult.warnings ?? []).length > 0}
              <Alert.Description>
                <ul class="list-disc pl-4">
                  {#each mergeResult.warnings ?? [] as warning (warning)}
                    <li>{warning}</li>
                  {/each}
                </ul>
              </Alert.Description>
            {/if}
          </Alert.Root>
        {/if}
        {#if rebaseResult}
          <Alert.Root data-testid="branches-compare-rebase-result">
            <CircleCheckIcon aria-hidden="true" />
            <Alert.Title>
              {m.branches_compare_rebase_done({
                count: rebaseResult.moved_migration_ids?.length ?? 0,
              })}
            </Alert.Title>
            {#if (rebaseResult.warnings ?? []).length > 0}
              <Alert.Description>
                <ul class="list-disc pl-4">
                  {#each rebaseResult.warnings ?? [] as warning (warning)}
                    <li>{warning}</li>
                  {/each}
                </ul>
              </Alert.Description>
            {/if}
          </Alert.Root>
        {/if}

        <section class="grid gap-2" data-testid="branches-compare-ancestor">
          <h3 class="font-semibold">{m.branches_compare_common_ancestor()}</h3>
          {#if data.common_ancestor}
            <p class="text-sm">
              <span class="font-mono">{data.common_ancestor.version}</span> — {data.common_ancestor
                .label}
            </p>
          {:else}
            <p class="text-sm text-text-secondary">{m.branches_compare_no_ancestor()}</p>
          {/if}
        </section>

        <div class="grid gap-6 md:grid-cols-2">
          <section class="grid gap-2" data-testid="branches-compare-only-source">
            <h3 class="font-semibold">
              {m.branches_compare_only_source({ name: sourceName })}
            </h3>
            {#if (data.migrations_only_in_source ?? []).length === 0}
              <p class="text-sm text-text-secondary">{m.branches_compare_no_migrations()}</p>
            {:else}
              <ul class="grid gap-2">
                {#each data.migrations_only_in_source ?? [] as migration (migration.version)}
                  <li class="flex flex-wrap items-center gap-2 text-sm">
                    <span class="font-mono">{migration.version}</span>
                    <span>{migration.label}</span>
                    <StatusBadge
                      kind="migration"
                      value={migration.applied ? "applied" : "pending"}
                    />
                  </li>
                {/each}
              </ul>
            {/if}
          </section>
          <section class="grid gap-2" data-testid="branches-compare-only-target">
            <h3 class="font-semibold">
              {m.branches_compare_only_target({ name: targetName })}
            </h3>
            {#if (data.migrations_only_in_target ?? []).length === 0}
              <p class="text-sm text-text-secondary">{m.branches_compare_no_migrations()}</p>
            {:else}
              <ul class="grid gap-2">
                {#each data.migrations_only_in_target ?? [] as migration (migration.version)}
                  <li class="flex flex-wrap items-center gap-2 text-sm">
                    <span class="font-mono">{migration.version}</span>
                    <span>{migration.label}</span>
                    <StatusBadge
                      kind="migration"
                      value={migration.applied ? "applied" : "pending"}
                    />
                  </li>
                {/each}
              </ul>
            {/if}
          </section>
        </div>

        <section class="grid gap-2" data-testid="branches-compare-overlaps">
          <h3 class="font-semibold">{m.branches_compare_overlap_objects()}</h3>
          {#if (data.affected_object_overlap ?? []).length === 0}
            <p class="text-sm text-text-secondary">{m.branches_compare_no_overlap()}</p>
          {:else}
            <ul class="grid gap-3">
              {#each data.affected_object_overlap ?? [] as overlap (overlap.conflict_id)}
                {@const severity = overlapSeverityEntry(overlap.severity)}
                <li class="grid gap-1 border-b pb-3 text-sm">
                  <div class="flex flex-wrap items-center gap-2">
                    <span class="font-mono">{overlap.name}</span>
                    <span
                      class={cn(
                        "rounded-full border px-2.5 py-0.5 text-xs font-medium",
                        TONE_CLASS[severity.tone]
                      )}
                    >
                      {severity.label()}
                    </span>
                    {#if overlap.is_destructive}
                      <RiskBadge level="destructive" />
                    {/if}
                  </div>
                  <p class="text-text-secondary">
                    <span class="font-mono">{versions(overlap.source_migrations)}</span> →
                    <span class="font-mono">{versions(overlap.target_migrations)}</span>
                  </p>
                </li>
              {/each}
            </ul>
          {/if}
        </section>

        <section class="grid gap-2" data-testid="branches-compare-checksums">
          <h3 class="font-semibold">{m.branches_compare_overlap_checksums()}</h3>
          {#if (data.sql_checksum_overlap ?? []).length === 0}
            <p class="text-sm text-text-secondary">{m.branches_compare_no_overlap()}</p>
          {:else}
            <ul class="grid gap-3">
              {#each data.sql_checksum_overlap ?? [] as overlap (overlap.checksum)}
                <li class="grid gap-1 border-b pb-3 text-sm">
                  <span class="font-mono break-all">{overlap.checksum}</span>
                  <p class="text-text-secondary">
                    <span class="font-mono">{versions(overlap.source_migrations)}</span> →
                    <span class="font-mono">{versions(overlap.target_migrations)}</span>
                  </p>
                </li>
              {/each}
            </ul>
          {/if}
        </section>

        {#if (data.warnings ?? []).length > 0}
          <section class="grid gap-2" data-testid="branches-compare-warnings">
            <h3 class="font-semibold">{m.branches_compare_warnings()}</h3>
            <ul class="list-disc pl-4 text-sm">
              {#each data.warnings ?? [] as warning (warning)}
                <li>{warning}</li>
              {/each}
            </ul>
          </section>
        {/if}

        <section class="grid gap-4" data-testid="branches-compare-conflicts">
          <h3 class="font-semibold">{m.branches_compare_conflicts()}</h3>
          {#if conflicts.status === "pending"}
            <div role="status" aria-busy="true" class="grid gap-2">
              <span class="sr-only">{m.branches_compare_pending()}</span>
              <Skeleton class="h-6 w-1/3" />
              <Skeleton class="h-4 w-full" />
            </div>
          {:else if conflicts.status === "error"}
            <ErrorState
              error={presentError(conflicts.error, {}, { operation: "read" })}
              onRetry={() => void conflicts.refetch()}
            />
          {:else if conflicts.data}
            {#if (conflicts.data.conflicts ?? []).length === 0}
              <p class="text-sm text-text-secondary">{m.branches_compare_no_conflicts()}</p>
            {:else}
              <ul class="grid gap-4">
                {#each conflicts.data.conflicts ?? [] as conflict, index (conflict.conflict_id)}
                  {@const severity = conflictSeverityEntry(conflict.severity)}
                  {@const draft = draftFor(conflict.conflict_id)}
                  <li class="grid gap-2 border-b pb-4">
                    <div class="flex flex-wrap items-center gap-2 text-sm">
                      <span class="font-mono">{conflict.name}</span>
                      <span
                        class={cn(
                          "rounded-full border px-2.5 py-0.5 text-xs font-medium",
                          TONE_CLASS[severity.tone]
                        )}
                      >
                        {severity.label()}
                      </span>
                      {#if conflict.is_destructive}
                        <RiskBadge level="destructive" />
                      {/if}
                    </div>
                    <p class="text-sm text-text-secondary">
                      <span class="font-mono">{versions(conflict.source_migrations ?? [])}</span> →
                      <span class="font-mono">{versions(conflict.target_migrations ?? [])}</span>
                    </p>
                    <div class="grid gap-1">
                      <Label for={`compare-resolution-${index}`}>
                        {m.branches_compare_resolution_label({ name: conflict.name })}
                      </Label>
                      <Select.Root
                        type="single"
                        value={draft.strategy || "__none__"}
                        onValueChange={(value) =>
                          setDraft(conflict.conflict_id, {
                            strategy: (value === "__none__" ? "" : value) as
                              ResolutionStrategy | "custom_sql" | "",
                          })}
                      >
                        <Select.Trigger
                          id={`compare-resolution-${index}`}
                          class="w-full"
                          data-testid={`branches-compare-resolution-${index}`}
                        >
                          {draft.strategy === ""
                            ? m.branches_compare_resolution_none()
                            : draft.strategy === "custom_sql"
                              ? m.branches_compare_strategy_custom_sql()
                              : resolutionStrategyLabel(draft.strategy)()}
                        </Select.Trigger>
                        <Select.Content>
                          <Select.Item
                            value="__none__"
                            label={m.branches_compare_resolution_none()}
                          />
                          {#each conflict.suggested_strategies ?? [] as strategy (strategy)}
                            <Select.Item
                              value={strategy}
                              label={resolutionStrategyLabel(strategy)()}
                            />
                          {/each}
                          <Select.Item
                            value="custom_sql"
                            label={m.branches_compare_strategy_custom_sql()}
                          />
                        </Select.Content>
                      </Select.Root>
                    </div>
                    {#if draft.strategy === "custom_sql"}
                      <div class="grid gap-1">
                        <Label for={`compare-resolution-sql-${index}`}>
                          {m.branches_compare_resolution_sql_label()}
                        </Label>
                        <Textarea
                          id={`compare-resolution-sql-${index}`}
                          data-testid={`branches-compare-resolution-sql-${index}`}
                          value={draft.sql}
                          oninput={(event) =>
                            setDraft(conflict.conflict_id, { sql: event.currentTarget.value })}
                        />
                      </div>
                    {/if}
                    {#if draft.strategy === "rename"}
                      <div class="grid gap-1">
                        <Label for={`compare-resolution-rename-${index}`}>
                          {m.branches_compare_resolution_rename_label()}
                        </Label>
                        <Input
                          id={`compare-resolution-rename-${index}`}
                          data-testid={`branches-compare-resolution-rename-${index}`}
                          value={draft.rename}
                          oninput={(event) =>
                            setDraft(conflict.conflict_id, { rename: event.currentTarget.value })}
                        />
                      </div>
                    {/if}
                  </li>
                {/each}
              </ul>
            {/if}

            {#if isAdmin}
              <div class="grid gap-4 border-t pt-4" data-testid="branches-compare-merge">
                <h4 class="font-semibold">{m.branches_compare_merge_title()}</h4>
                <fieldset class="grid gap-2">
                  <legend class="text-sm font-medium">
                    {m.branches_compare_merge_mode()}
                  </legend>
                  <label class="flex items-center gap-2 text-sm">
                    <input
                      type="radio"
                      name="merge-mode"
                      value="move"
                      checked={mode === "move"}
                      onchange={() => (mode = "move")}
                    />
                    {m.branches_compare_merge_mode_move()}
                  </label>
                  <label class="flex items-center gap-2 text-sm">
                    <input
                      type="radio"
                      name="merge-mode"
                      value="squash"
                      checked={mode === "squash"}
                      onchange={() => (mode = "squash")}
                    />
                    {m.branches_compare_merge_mode_squash()}
                  </label>
                </fieldset>
                {#if mode === "squash"}
                  <div class="grid gap-1">
                    <Label for="compare-squash-label">
                      {m.branches_compare_merge_squash_label()}
                    </Label>
                    <Input
                      id="compare-squash-label"
                      data-testid="branches-compare-squash-label"
                      maxlength={255}
                      bind:value={squashLabel}
                    />
                  </div>
                {/if}
                <div class="grid gap-1">
                  <Button
                    disabled={mergeDisabled}
                    data-testid="branches-compare-merge-button"
                    onclick={() => void submitMerge()}
                  >
                    {m.branches_compare_merge_button({
                      source: sourceName,
                      target: targetName,
                    })}
                  </Button>
                  {#if mergeReason}
                    <p class="text-sm text-text-secondary">{mergeReason}</p>
                  {/if}
                  {#if mergeError}
                    <p role="alert" class="text-sm text-destructive">{mergeError}</p>
                  {/if}
                </div>
              </div>
            {:else}
              <p class="text-sm text-text-secondary">{m.branches_compare_admin_only()}</p>
            {/if}
          {/if}
        </section>

        {#if isAdmin}
          <section class="grid gap-4" data-testid="branches-compare-rebase">
            <h3 class="font-semibold">{m.branches_compare_rebase_title()}</h3>
            <div class="grid gap-1">
              <Label for="compare-rebase-target">
                {m.branches_compare_rebase_target()}
              </Label>
              <Select.Root
                type="single"
                value={rebaseTargetId || "__head__"}
                onValueChange={(value) => (rebaseTargetId = value === "__head__" ? "" : value)}
              >
                <Select.Trigger
                  id="compare-rebase-target"
                  class="w-full"
                  data-testid="branches-compare-rebase-target"
                >
                  {#if rebaseTargetId}
                    {@const picked = targetMigrations.find(
                      (migration) => migration.id === rebaseTargetId
                    )}
                    {picked
                      ? `${picked.version} — ${picked.label}`
                      : m.branches_compare_rebase_head()}
                  {:else}
                    {m.branches_compare_rebase_head()}
                  {/if}
                </Select.Trigger>
                <Select.Content>
                  <Select.Item value="__head__" label={m.branches_compare_rebase_head()} />
                  {#each targetMigrations as migration (migration.id)}
                    <Select.Item
                      value={migration.id}
                      label={`${migration.version} — ${migration.label}`}
                    />
                  {/each}
                </Select.Content>
              </Select.Root>
            </div>
            <div class="grid gap-1">
              <Button
                disabled={rebaseMutation.pending}
                data-testid="branches-compare-rebase-button"
                onclick={() => void submitRebase()}
              >
                {m.branches_compare_rebase_button({
                  source: sourceName,
                  target: targetName,
                })}
              </Button>
              {#if rebaseError}
                <p role="alert" class="text-sm text-destructive">{rebaseError}</p>
              {/if}
            </div>
          </section>
        {/if}
      {/snippet}
    </AsyncView>
  {/if}
</div>
