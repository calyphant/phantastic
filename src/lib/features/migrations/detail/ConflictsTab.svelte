<script lang="ts">
  import CircleCheckIcon from "@lucide/svelte/icons/circle-check";
  import TriangleAlertIcon from "@lucide/svelte/icons/triangle-alert";
  import { createQuery } from "@tanstack/svelte-query";
  import { untrack } from "svelte";
  import {
    browserClient,
    getConflictDiff,
    workspace,
    type MigrationResponse,
  } from "#lib/api/index.ts";
  import { TONE_CLASS } from "#lib/components/badges/tone.ts";
  import CodeView from "#lib/components/code/CodeView.svelte";
  import EmptyState from "#lib/components/states/EmptyState.svelte";
  import ErrorState from "#lib/components/states/ErrorState.svelte";
  import Unknown from "#lib/components/states/Unknown.svelte";
  import * as Alert from "#lib/components/ui/alert/index.ts";
  import { Badge } from "#lib/components/ui/badge/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import * as Select from "#lib/components/ui/select/index.ts";
  import { Skeleton } from "#lib/components/ui/skeleton/index.ts";
  import {
    isPartial,
    objectSummary,
    pendingName,
    schemasOf,
    severityOf,
  } from "#lib/domain/migrations/conflicts.ts";
  import { presentError } from "#lib/features/errors/present.ts";
  import { m } from "#paraglide/messages.js";
  import { migrationsKeys } from "../keys.ts";
  import ExplainConflicts from "./ExplainConflicts.svelte";

  // A migration's Conflicts tab (Phase 6 task 35, D16): the server's `conflict-diff` for one
  // schema, offered from the schemas the row's `affected_objects` name. Each conflicting object is
  // a card with its severity and code, the pending change against this one, and their SQL. A
  // partial simulation says so before anything else, since the report may then miss a conflict.
  // Fields a version 1 report leaves `null` read Unknown (C43). Resolve opens the page's panel
  // (task 36) when the row's actions allow it.

  let {
    workspaceId,
    connectionId,
    row,
    resolve,
  }: {
    workspaceId: string;
    connectionId: string;
    row: MigrationResponse;
    /** The row's Resolve action and its handler, when the viewer may resolve (D16). */
    resolve?: { enabled: boolean; reasons: string[]; open: () => void };
  } = $props();

  const schemas = $derived(schemasOf(row));
  let chosen = $state(untrack(() => schemasOf(row)[0]!));
  // A refetched row that no longer names the chosen schema falls back to its first.
  const schema = $derived(schemas.includes(chosen) ? chosen : schemas[0]!);

  const scope = $derived(workspace(workspaceId));
  const query = createQuery(() => ({
    queryKey: migrationsKeys.conflictDiff(scope, connectionId, row.id, schema),
    queryFn: ({ signal }: { signal: AbortSignal }) =>
      getConflictDiff(browserClient(scope), connectionId, row.id, schema, signal),
  }));
  const report = $derived(query.data);
</script>

<section aria-label={m.migrations_tab_conflicts()} class="grid gap-4" data-testid="conflicts-tab">
  {#if resolve}
    <div class="flex flex-wrap items-center gap-3">
      <Button disabled={!resolve.enabled} onclick={resolve.open} data-testid="conflicts-resolve"
        >{m.migrations_resolve()}</Button
      >
      {#each resolve.reasons as reason (reason)}
        <span class="text-sm text-text-secondary">{reason}</span>
      {/each}
    </div>
  {/if}
  {#if schemas.length > 1}
    <Select.Root type="single" value={schema} onValueChange={(next) => next && (chosen = next)}>
      <Select.Trigger
        class="w-56"
        aria-label={m.migrations_conflicts_schema()}
        data-testid="conflict-schema">{schema}</Select.Trigger
      >
      <Select.Content>
        {#each schemas as name (name)}<Select.Item value={name} label={name} />{/each}
      </Select.Content>
    </Select.Root>
  {/if}

  {#if query.status === "pending"}
    <div class="grid gap-2" aria-busy="true">
      {#each [0, 1] as i (i)}<Skeleton class="h-24 w-full" />{/each}
    </div>
  {:else if query.status === "error"}
    <ErrorState
      error={presentError(query.error, {}, { operation: "read" })}
      onRetry={() => void query.refetch()}
    />
  {:else if report}
    {#if resolve}
      <ExplainConflicts {workspaceId} {connectionId} migrationId={row.id} />
    {/if}
    {#if isPartial(report)}
      <Alert.Root data-testid="conflicts-partial">
        <TriangleAlertIcon aria-hidden="true" />
        <Alert.Title>{m.migrations_conflicts_partial()}</Alert.Title>
        <Alert.Description>
          <p>{m.migrations_conflicts_partial_hint()}</p>
          {#if report.unsupported_sql_fragments.length > 0}
            <ul class="mt-1 grid gap-1">
              {#each report.unsupported_sql_fragments as fragment (`${fragment.migration_id}:${fragment.statement_index}`)}
                <li>
                  <p>
                    {m.migrations_conflicts_statement({
                      index: fragment.statement_index + 1,
                      reason: fragment.reason,
                    })}
                  </p>
                  <code class="font-mono text-xs break-all">{fragment.redacted_sql_snippet}</code>
                </li>
              {/each}
            </ul>
          {/if}
        </Alert.Description>
      </Alert.Root>
    {/if}

    {#if report.conflicts_by_object.length === 0}
      <EmptyState
        icon={CircleCheckIcon}
        title={m.migrations_conflicts_none()}
        description={schemas.length > 1 ? m.migrations_conflicts_none_hint() : undefined}
      />
    {:else}
      <ul class="grid gap-3">
        {#each report.conflicts_by_object as group (group.object_path)}
          <li class="rounded-lg border border-border bg-card p-4" data-testid="conflict-object">
            <h3 class="mb-2 font-mono text-sm font-medium break-all">{group.object_path}</h3>
            <ul class="grid gap-3">
              {#each group.conflicts as conflict, i (conflict.conflict_id ?? i)}
                {@const severity = severityOf(conflict.severity)}
                {@const pending = objectSummary(conflict.pending_object)}
                {@const incoming = objectSummary(conflict.incoming_object)}
                {@const other = pendingName(conflict)}
                <li class="grid gap-2" data-testid="conflict-card" data-code={conflict.code}>
                  <div class="flex flex-wrap items-center gap-2">
                    <Badge variant="outline" class={TONE_CLASS[severity.tone]}
                      >{severity.label}</Badge
                    >
                    <span class="font-mono text-xs text-text-secondary">{conflict.code}</span>
                    {#if conflict.requires_approval}
                      <Badge variant="outline">{m.migrations_conflicts_needs_approval()}</Badge>
                    {/if}
                  </div>
                  <p class="text-sm">{conflict.message}</p>
                  <dl class="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
                    <dt class="text-text-secondary">{m.migrations_conflicts_with()}</dt>
                    <dd data-testid="conflict-with">
                      {#if other}<span class="font-mono">{other}</span>{:else}<Unknown />{/if}
                    </dd>
                    <dt class="text-text-secondary">{m.migrations_conflicts_pending_change()}</dt>
                    <dd data-testid="conflict-pending">
                      {#if pending}{pending}{:else}<Unknown />{/if}
                    </dd>
                    <dt class="text-text-secondary">{m.migrations_conflicts_this_change()}</dt>
                    <dd data-testid="conflict-incoming">
                      {#if incoming}{incoming}{:else}<Unknown />{/if}
                    </dd>
                  </dl>
                  {#if conflict.sql_snippets.pending}
                    <CodeView
                      code={conflict.sql_snippets.pending}
                      label={m.migrations_conflicts_pending_sql()}
                    />
                  {/if}
                </li>
              {/each}
            </ul>
          </li>
        {/each}
      </ul>
    {/if}

    {#if report.sql_preview.pending.length > 0}
      <section aria-labelledby="conflicts-pending-sql" class="grid gap-2">
        <h3 id="conflicts-pending-sql" class="text-sm font-medium">
          {m.migrations_conflicts_pending_sql()}
        </h3>
        {#each report.sql_preview.pending as item (item.migration_id)}
          <div class="grid gap-1" data-testid="pending-sql">
            <p class="text-sm">
              <span class="font-mono text-xs text-text-secondary">{item.version}</span>
              {item.label}
            </p>
            {#if item.sql}
              <CodeView code={item.sql} label={`${item.version} ${item.label}`} />
            {:else}
              <p class="text-sm text-text-secondary">{m.migrations_conflicts_sql_redacted()}</p>
            {/if}
          </div>
        {/each}
      </section>
    {/if}

    {#if report.recommended_actions.length > 0}
      <section aria-labelledby="conflicts-recommended" data-testid="conflicts-recommended">
        <h3 id="conflicts-recommended" class="mb-1 text-sm font-medium">
          {m.migrations_conflicts_recommended()}
        </h3>
        <ul class="list-disc pl-5 text-sm">
          {#each report.recommended_actions as action (action.code)}
            <li data-code={action.code}>{action.label}</li>
          {/each}
        </ul>
      </section>
    {/if}
  {/if}
</section>
