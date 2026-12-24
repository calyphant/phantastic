<script lang="ts">
  import TriangleAlertIcon from "@lucide/svelte/icons/triangle-alert";
  import { createQuery } from "@tanstack/svelte-query";
  import { browserClient, suggestRenameResolution, workspace } from "#lib/api/index.ts";
  import CodeView from "#lib/components/code/CodeView.svelte";
  import EmptyState from "#lib/components/states/EmptyState.svelte";
  import ErrorState from "#lib/components/states/ErrorState.svelte";
  import * as Alert from "#lib/components/ui/alert/index.ts";
  import { Badge } from "#lib/components/ui/badge/index.ts";
  import * as RadioGroup from "#lib/components/ui/radio-group/index.ts";
  import { Skeleton } from "#lib/components/ui/skeleton/index.ts";
  import { presentError } from "#lib/features/errors/present.ts";
  import { m } from "#paraglide/messages.js";
  import { migrationsKeys } from "../keys.ts";

  // Convert to rename (Phase 6 task 37): the server's deterministic rename suggestions, each a card
  // with the old and new object, its confidence, the SQL and its risks. The person picks one; the
  // resolve request then sends `convert_to_rename` with that `rename_suggestion_index`. Nothing is
  // applied here: suggestions are never auto-applied (`auto_apply` is always false).

  let {
    workspaceId,
    connectionId,
    migrationId,
    selected = $bindable(null),
    idPrefix,
  }: {
    workspaceId: string;
    connectionId: string;
    migrationId: string;
    /** The chosen suggestion's index, or `null` while none is chosen. */
    selected: number | null;
    idPrefix: string;
  } = $props();

  const scope = $derived(workspace(workspaceId));
  // A POST that only reads: it is keyed like a read so it is asked once per open panel.
  const query = createQuery(() => ({
    queryKey: migrationsKeys.row(scope, connectionId, migrationId).concat("rename-suggestions"),
    queryFn: ({ signal }: { signal: AbortSignal }) =>
      suggestRenameResolution(browserClient(scope), connectionId, migrationId, signal),
    staleTime: Infinity,
  }));
  const report = $derived(query.data);
  const suggestions = $derived(report?.suggestions ?? []);

  const objectName = (object: {
    schema_name?: string | null;
    table_name?: string | null;
    name: string;
    type: string;
  }) =>
    `${object.type} ${[object.schema_name, object.table_name, object.name].filter(Boolean).join(".")}`;
  const CONFIDENCE = {
    high: m.migrations_rename_confidence_high,
    medium: m.migrations_rename_confidence_medium,
    low: m.migrations_rename_confidence_low,
  } as const;
</script>

<section
  aria-label={m.migrations_rename_title()}
  class="grid gap-3"
  data-testid="rename-suggestions"
>
  {#if query.status === "pending"}
    <Skeleton class="h-24 w-full" />
  {:else if query.status === "error"}
    <ErrorState
      error={presentError(query.error, {}, { operation: "read" })}
      onRetry={() => void query.refetch()}
    />
  {:else if suggestions.length === 0}
    <EmptyState title={m.migrations_rename_none()} />
  {:else}
    {#if report && (report.risks ?? []).length > 0}
      <Alert.Root>
        <TriangleAlertIcon aria-hidden="true" />
        <Alert.Title>{m.migrations_rename_risks()}</Alert.Title>
        <Alert.Description>
          <ul class="list-disc pl-5">
            {#each report.risks ?? [] as risk, i (i)}<li>{risk}</li>{/each}
          </ul>
        </Alert.Description>
      </Alert.Root>
    {/if}
    <RadioGroup.Root
      value={selected === null ? undefined : String(selected)}
      onValueChange={(next) => (selected = next === undefined ? null : Number(next))}
      aria-label={m.migrations_rename_title()}
      class="grid gap-3"
    >
      {#each suggestions as suggestion, i (i)}
        <div class="flex gap-3 rounded-lg border border-border p-3" data-testid={`rename-${i}`}>
          <RadioGroup.Item value={String(i)} id={`${idPrefix}-rename-${i}`} class="mt-1" />
          <label for={`${idPrefix}-rename-${i}`} class="grid flex-1 gap-2 text-sm">
            <span class="flex flex-wrap items-center gap-2">
              <span class="font-mono">{objectName(suggestion.old_object)}</span>
              <span aria-hidden="true">→</span>
              <span class="sr-only">{m.migrations_rename_to()}</span>
              <span class="font-mono">{objectName(suggestion.new_object)}</span>
            </span>
            <span class="flex flex-wrap gap-2">
              <Badge variant="outline">{CONFIDENCE[suggestion.confidence]()}</Badge>
              {#if suggestion.required_approval}
                <Badge variant="outline">{m.migrations_conflicts_needs_approval()}</Badge>
              {/if}
              {#if suggestion.required_confirmation}
                <Badge variant="outline">{m.migrations_rename_needs_confirmation()}</Badge>
              {/if}
            </span>
          </label>
        </div>
        <div class="-mt-1 grid gap-2 pl-8">
          <CodeView code={suggestion.generated_sql_suggestion} label={m.migrations_rename_sql()} />
          {#if suggestion.risks.length > 0}
            <ul class="list-disc pl-5 text-sm text-text-secondary">
              {#each suggestion.risks as risk, j (j)}<li>{risk}</li>{/each}
            </ul>
          {/if}
        </div>
      {/each}
    </RadioGroup.Root>
  {/if}
</section>
