<script lang="ts">
  import type { ExplainResponse } from "#lib/api/index.ts";
  import CodeView from "#lib/components/code/CodeView.svelte";
  import { formatDuration } from "#lib/domain/format/quantity.ts";
  import { parseExplainPlan } from "#lib/domain/query/explain.ts";
  import { m } from "#paraglide/messages.js";
  import { getLocale } from "#paraglide/runtime.js";
  import PlanTreeNode from "./PlanTreeNode.svelte";

  // Accessible collapsible tree rendering Postgres EXPLAIN JSON alongside optional raw text plan
  // (Phase 7 D12). Shows timing and buffer values strictly from raw server output.
  let { response }: { response: ExplainResponse | null } = $props();

  const locale = $derived(getLocale());
  const parsed = $derived(response ? parseExplainPlan(response.plan) : null);
  const fmtMs = (ms: number) =>
    ms < 1
      ? new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }).format(ms) + " ms"
      : (formatDuration(ms, locale) ?? `${ms} ms`);
</script>

{#if !response}
  <p class="rounded-md border border-dashed p-6 text-center text-sm text-muted-foreground">
    {m.plan_empty()}
  </p>
{:else}
  <div class="grid gap-4" data-slot="plan-tree">
    {#if parsed && (parsed.planningTimeMs !== null || parsed.executionTimeMs !== null)}
      <div class="flex flex-wrap gap-3 text-xs text-muted-foreground">
        {#if parsed.planningTimeMs !== null}
          <span class="font-mono"
            >{m.plan_planning_time_fmt({ time: fmtMs(parsed.planningTimeMs) })}</span
          >
        {/if}
        {#if parsed.executionTimeMs !== null}
          <span class="font-mono"
            >{m.plan_execution_time_fmt({ time: fmtMs(parsed.executionTimeMs) })}</span
          >
        {/if}
      </div>
    {/if}

    {#if parsed?.truncated}
      <p class="text-xs text-muted-foreground" role="status">{m.plan_truncated_notice()}</p>
    {/if}

    {#if parsed && parsed.roots.length > 0}
      <ul role="tree" aria-label={m.query_plan_tab()} class="grid gap-1 rounded-md border p-2">
        {#each parsed.roots as root (root.id)}
          <PlanTreeNode node={root} analyzed={response.analyzed} />
        {/each}
      </ul>
    {/if}

    {#if response.text_plan}
      <CodeView code={response.text_plan} label={m.query_plan_tab()} />
    {:else}
      <p class="text-xs text-muted-foreground">{m.plan_text_unavailable()}</p>
    {/if}
  </div>
{/if}
