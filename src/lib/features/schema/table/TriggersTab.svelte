<script lang="ts">
  import type { TableDetailResponse } from "#lib/api/index.ts";
  import CodeView from "#lib/components/code/CodeView.svelte";
  import EmptyState from "#lib/components/states/EmptyState.svelte";
  import Unknown from "#lib/components/states/Unknown.svelte";
  import { Badge } from "#lib/components/ui/badge/index.ts";
  import { m } from "#paraglide/messages.js";

  // The Triggers tab (Phase 5 task 31, D34). `triggers_known: false` is Unknown, never "No
  // triggers" (C43).

  let { detail }: { detail: TableDetailResponse } = $props();
  const triggers = $derived(detail.triggers ?? []);

  const STATES: Record<string, () => string> = {
    origin: m.table_page_trigger_origin,
    disabled: m.table_page_trigger_disabled,
    replica: m.table_page_trigger_replica,
    always: m.table_page_trigger_always,
  };
</script>

{#if detail.triggers_known === false}
  <p data-testid="triggers-unknown"><Unknown reason={m.table_page_triggers_unknown()} /></p>
{:else if triggers.length === 0}
  <EmptyState title={m.table_page_no_triggers()} />
{:else}
  <ul class="grid gap-3" data-testid="triggers-list">
    {#each triggers as trigger (trigger.name)}
      <li class="rounded-lg border border-border p-3">
        <div class="flex flex-wrap items-center gap-2">
          <span class="font-mono font-medium">{trigger.name}</span>
          <Badge variant="outline"
            >{trigger.timing ?? ""} {(trigger.events ?? []).join(" OR ")}</Badge
          >
          {#if trigger.level}<Badge variant="outline">{trigger.level}</Badge>{/if}
          {#if trigger.enable_state}
            <Badge
              variant={trigger.enable_state === "disabled" ? "secondary" : "outline"}
              data-testid="trigger-state"
              >{STATES[trigger.enable_state]?.() ?? trigger.enable_state}</Badge
            >
          {/if}
        </div>
        <dl class="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
          <dt class="text-text-secondary">{m.table_page_col_function()}</dt>
          <dd class="font-mono">{trigger.function_binding ?? ""}</dd>
          {#if trigger.update_columns?.length}
            <dt class="text-text-secondary">{m.table_page_col_columns()}</dt>
            <dd class="font-mono">
              {m.table_page_trigger_update_of({ columns: trigger.update_columns.join(", ") })}
            </dd>
          {/if}
        </dl>
        {#if trigger.when_expression}
          <p class="mt-2 text-sm text-text-secondary">{m.table_page_col_when()}</p>
          <CodeView code={trigger.when_expression} label={m.table_page_col_when()} />
        {/if}
      </li>
    {/each}
  </ul>
{/if}
