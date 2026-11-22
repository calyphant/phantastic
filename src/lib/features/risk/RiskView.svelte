<script lang="ts">
  import RiskBadge from "#lib/components/badges/RiskBadge.svelte";
  import { riskEntry } from "#lib/components/badges/risk.ts";
  import CodeView from "#lib/components/code/CodeView.svelte";
  import { m } from "#paraglide/messages.js";

  // What a change will do, in the server's words (C48): its risk level, the reasons the server
  // gave, and the SQL it will run. Nothing here is computed in the console. A level the server
  // did not classify is shown as risky, and says so.

  let {
    level,
    reasons = [],
    sql,
    sqlLabel = m.risk_sql_label(),
  }: {
    /** `risk_level` as returned; missing or unknown is risky. */
    level: string | null | undefined;
    /** `risk_reasons` as returned. */
    reasons?: readonly string[] | null;
    /** The statements as returned, shown one after another and never rewritten. */
    sql: string | readonly string[];
    sqlLabel?: string;
  } = $props();

  const classified = $derived(riskEntry(level).classified);
  const code = $derived(typeof sql === "string" ? sql : sql.join("\n\n"));
  const lines = $derived(reasons ?? []);
</script>

<section class="grid min-w-0 gap-3" aria-label={m.risk_view_label()}>
  <div class="flex flex-wrap items-center gap-2">
    <span class="text-sm font-medium">{m.risk_level_label()}</span>
    <!-- The reasons are listed below, so the badge does not repeat them in a card. -->
    <RiskBadge {level} />
  </div>
  {#if lines.length > 0 || !classified}
    <ul class="list-disc space-y-1 pl-5 text-sm" aria-label={m.risk_reasons()}>
      {#each lines as line, index (index)}
        <li>{line}</li>
      {/each}
      {#if !classified}
        <li>{m.risk_unclassified()}</li>
      {/if}
    </ul>
  {/if}
  {#if code.trim()}
    <div class="max-h-64 overflow-auto rounded-md border border-border">
      <CodeView {code} label={sqlLabel} />
    </div>
  {:else}
    <p class="text-sm text-muted-foreground">{m.risk_no_sql()}</p>
  {/if}
</section>
