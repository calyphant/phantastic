<script lang="ts">
  import TriangleAlertIcon from "@lucide/svelte/icons/triangle-alert";
  import type { Snippet } from "svelte";
  import type { DiffResult, SchemaChangeView } from "#lib/api/index.ts";
  import CodeView from "#lib/components/code/CodeView.svelte";
  import * as Alert from "#lib/components/ui/alert/index.ts";
  import { Badge } from "#lib/components/ui/badge/index.ts";
  import { m } from "#paraglide/messages.js";

  // A Compare result (Phase 5 task 78, D28): the direction, the summary, the changes grouped by
  // the kind of object with destructive ones marked in text, a partial-result banner when some
  // objects could not be compared, and the SQL read-only. This connection is always the source,
  // so the SQL changes it to match the target.

  type ObjectType = SchemaChangeView["object_type"];

  let {
    result,
    partial = null,
    actions,
  }: {
    result: DiffResult;
    /** The job's `error` on a completed job, shown as given. */
    partial?: string | null;
    /** "Save as migration", shown beside the SQL. */
    actions?: Snippet;
  } = $props();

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

  const groups = $derived(
    ORDER.map((type) => ({
      type,
      changes: result.changes.filter((c) => c.object_type === type),
    })).filter((g) => g.changes.length > 0)
  );
  const destructive = $derived(result.changes.filter((c) => c.is_destructive).length);
</script>

<section class="grid gap-4" aria-labelledby="diff-result-title" data-testid="diff-result">
  <div class="grid gap-1">
    <h2 id="diff-result-title" class="text-base font-semibold">{m.compare_result_title()}</h2>
    <p class="text-sm" data-testid="diff-direction">
      {m.compare_direction({ source: result.source_label, target: result.target_label })}
    </p>
    <p class="text-sm text-text-secondary">{result.summary}</p>
    {#if result.diff_source === "schema_only"}
      <p class="text-xs text-text-secondary">{m.compare_schema_only()}</p>
    {/if}
  </div>

  {#if partial}
    <Alert.Root data-testid="diff-partial">
      <TriangleAlertIcon aria-hidden="true" />
      <Alert.Title>{m.compare_partial()}</Alert.Title>
      <Alert.Description>{partial}</Alert.Description>
    </Alert.Root>
  {/if}

  {#if result.changes.length === 0}
    <p class="text-sm" data-testid="diff-same">
      {m.compare_same({ target: result.target_label })}
    </p>
  {:else}
    <p class="flex flex-wrap items-center gap-2 text-sm">
      {m.compare_change_count({ count: result.changes.length })}
      {#if destructive > 0}
        <Badge variant="destructive">{m.compare_destructive_count({ count: destructive })}</Badge>
      {/if}
    </p>
    {#each groups as group (group.type)}
      <section class="grid gap-1" aria-labelledby={`diff-group-${group.type}`}>
        <h3 id={`diff-group-${group.type}`} class="text-sm font-medium">
          {OBJECT_LABEL[group.type]()} ({group.changes.length})
        </h3>
        <ul class="grid gap-1" data-testid={`diff-group-${group.type}`}>
          {#each group.changes as change, index (`${change.object_name}:${change.kind}:${index}`)}
            <li class="flex flex-wrap items-baseline gap-2 text-sm">
              <Badge variant="outline">{change.kind}</Badge>
              <span class="font-mono"
                >{change.table_name && group.type !== "table"
                  ? `${change.table_name}.${change.object_name}`
                  : change.object_name}</span
              >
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

  {#if result.sql.trim()}
    <div class="grid gap-2">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <h3 class="text-sm font-medium">{m.compare_sql()}</h3>
        {@render actions?.()}
      </div>
      <CodeView code={result.sql} label={m.compare_sql()} />
    </div>
  {/if}
</section>
