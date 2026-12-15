<script lang="ts">
  import { createQuery } from "@tanstack/svelte-query";
  import {
    browserClient,
    historyDiff,
    isApiError,
    workspace,
    type HistoryDiffResponse,
    type SchemaChangeView,
  } from "#lib/api/index.ts";
  import AsyncView from "#lib/components/async-view/AsyncView.svelte";
  import RiskBadge from "#lib/components/badges/RiskBadge.svelte";
  import CodeView from "#lib/components/code/CodeView.svelte";
  import ErrorState from "#lib/components/states/ErrorState.svelte";
  import * as Alert from "#lib/components/ui/alert/index.ts";
  import { Badge } from "#lib/components/ui/badge/index.ts";
  import { Label } from "#lib/components/ui/label/index.ts";
  import { Switch } from "#lib/components/ui/switch/index.ts";
  import { changeKindVerb } from "#lib/domain/migrations/compare.ts";
  import { diffPause } from "#lib/features/schema/compare/diff-pause.svelte.ts";
  import { schemaKeys } from "#lib/features/schema/keys.ts";
  import { m } from "#paraglide/messages.js";

  // The history-diff panel (Phase 6 task 63): the schema between two migration versions, as
  // the server answers it. Structural by default; Semantic is a switch, and the read is a new
  // one when it flips. A `429` pauses this panel and Compare together through the shared
  // `diffPause`; the panel shows the pause instead of a loading skeleton while it holds.
  // `migration_count` is a migration count in structural mode and a change count in semantic
  // mode (schema-intelligence.md), so the count line says which one it is. The server
  // provisions the scratch for a semantic diff itself (2026-12-13, backend question 90), so
  // the panel sends the semantic flag only, never a scratch URL; a stored migration the
  // scratch guard refuses answers 400 `SCRATCH_SQL_REFUSED`, and the panel shows the server's
  // reason for it — `presentError` would only say the read failed.

  type ObjectType = SchemaChangeView["object_type"];

  const OBJECT_LABEL: Record<ObjectType, () => string> = {
    schema: m.compare_object_schema,
    extension: m.compare_object_extension,
    enum: m.compare_object_enum,
    sequence: m.compare_object_sequence,
    table: m.compare_object_table,
    column: m.compare_object_column,
    primary_key: m.compare_object_primary_key,
    foreign_key: m.compare_object_foreign_key,
    constraint: m.compare_object_constraint,
    index: m.compare_object_index,
  };
  const ORDER = Object.keys(OBJECT_LABEL) as ObjectType[];

  let {
    workspaceId,
    connectionId,
    fromVersion,
    toVersion,
  }: {
    workspaceId: string;
    connectionId: string;
    fromVersion: string;
    toVersion: string;
  } = $props();

  const scope = $derived(workspace(workspaceId));
  let semantic = $state(false);

  const diff = createQuery(() => ({
    queryKey: schemaKeys.historyDiff(scope, connectionId, fromVersion, toVersion, semantic),
    queryFn: ({ signal }: { signal: AbortSignal }): Promise<HistoryDiffResponse> =>
      historyDiff(
        browserClient(scope),
        connectionId,
        { from_version: fromVersion, to_version: toVersion, semantic },
        signal
      ),
    enabled: !diffPause.paused,
  }));

  $effect(() => {
    const error = diff.error;
    if (error && isApiError(error) && error.status === 429 && !diffPause.paused) {
      diffPause.pause(error.retryAfter);
    }
  });

  const pausedAt = $derived(
    diffPause.until === null
      ? null
      : new Date(diffPause.until).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
  );

  /** The server's reason for a refused semantic diff, or null for any other failure. */
  const scratchRefusal = $derived.by(() => {
    const error = diff.error;
    if (!isApiError(error) || error.code !== "SCRATCH_SQL_REFUSED") return null;
    return error.message;
  });

  const groupsOf = (changes: SchemaChangeView[]) =>
    ORDER.map((type) => ({
      type,
      changes: changes.filter((change) => change.object_type === type),
    })).filter((group) => group.changes.length > 0);
</script>

<div class="grid gap-4" data-testid="history-diff-panel">
  <p class="flex flex-wrap items-center gap-2 text-sm">
    <span class="font-mono">{fromVersion}</span>
    <span aria-hidden="true">→</span>
    <span class="font-mono">{toVersion}</span>
  </p>

  <div class="flex flex-wrap items-center gap-2">
    <Switch
      id="history-diff-semantic"
      bind:checked={semantic}
      data-testid="history-diff-semantic"
    />
    <Label for="history-diff-semantic">{m.migrations_compare_semantic()}</Label>
    <span class="text-xs text-text-secondary">{m.migrations_compare_semantic_hint()}</span>
  </div>

  {#if diffPause.paused}
    <Alert.Root data-testid="history-diff-paused">
      <Alert.Title>{m.compare_paused()}</Alert.Title>
      <Alert.Description>{m.compare_paused_until({ time: pausedAt ?? "" })}</Alert.Description>
    </Alert.Root>
  {:else}
    <AsyncView query={diff}>
      {#snippet error(presented, retry)}
        {#if scratchRefusal}
          <Alert.Root variant="destructive" data-testid="history-diff-scratch-refused">
            <Alert.Title>{m.compare_scratch_refused_title()}</Alert.Title>
            <Alert.Description>{scratchRefusal}</Alert.Description>
          </Alert.Root>
        {:else}
          <ErrorState error={presented} onRetry={retry} />
        {/if}
      {/snippet}
      {#snippet success(data)}
        <p class="text-sm">{data.summary}</p>
        <p class="flex flex-wrap items-center gap-2 text-sm">
          {semantic
            ? m.migrations_compare_count_changes({ count: data.migration_count })
            : m.migrations_compare_count_migrations({ count: data.migration_count })}
          {#if data.has_destructive_changes}
            <RiskBadge level="destructive" />
          {/if}
        </p>

        {#if data.changes.length === 0}
          <p class="text-sm text-text-secondary">{m.migrations_compare_no_changes()}</p>
        {:else}
          <p class="text-sm">{m.compare_change_count({ count: data.changes.length })}</p>
          {#each groupsOf(data.changes) as group (group.type)}
            <section class="grid gap-1" aria-labelledby={`history-diff-group-${group.type}`}>
              <h3 id={`history-diff-group-${group.type}`} class="text-sm font-medium">
                {OBJECT_LABEL[group.type]()} ({group.changes.length})
              </h3>
              <ul class="grid gap-1" data-testid={`history-diff-group-${group.type}`}>
                {#each group.changes as change, index (`${change.object_name}:${change.kind}:${index}`)}
                  <li class="flex flex-wrap items-baseline gap-2 text-sm">
                    <Badge variant="outline">{changeKindVerb(change.kind)()}</Badge>
                    <span class="font-mono">
                      {change.table_name && group.type !== "table"
                        ? `${change.table_name}.${change.object_name}`
                        : change.object_name}
                    </span>
                    {#if change.is_destructive}
                      <Badge variant="destructive">{m.compare_destructive()}</Badge>
                    {/if}
                    {#if change.detail}
                      <span class="text-xs text-text-secondary">{change.detail}</span>
                    {/if}
                  </li>
                {/each}
              </ul>
            </section>
          {/each}
        {/if}

        {#if data.up_sql.trim()}
          <div class="grid gap-2">
            <h3 class="text-sm font-medium">{m.compare_sql()}</h3>
            <CodeView code={data.up_sql} label={m.compare_sql()} />
          </div>
        {/if}
        {#if data.down_sql?.trim()}
          <div class="grid gap-2">
            <h3 class="text-sm font-medium">{m.migrations_compare_down_sql()}</h3>
            <CodeView code={data.down_sql} label={m.migrations_compare_down_sql()} />
          </div>
        {/if}
      {/snippet}
    </AsyncView>
  {/if}
</div>
