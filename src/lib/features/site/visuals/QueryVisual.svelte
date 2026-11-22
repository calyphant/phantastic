<script lang="ts">
  import SquareIcon from "@lucide/svelte/icons/square";
  import { m } from "#paraglide/messages.js";
  import { count } from "../mocks/format.ts";
  import MockFrame from "../mocks/MockFrame.svelte";
  import { BAR, BUTTON } from "./parts.ts";

  // Query: a big result arriving as it is read, a stop that ends it on the database, and a plan
  // with real timings that left nothing behind.
  const plan = [
    { node: "Hash Join", ms: 38, depth: 0 },
    { node: "Seq Scan on events", ms: 412, depth: 1 },
    { node: "Index Scan on users", ms: 6, depth: 1 },
  ];
</script>

<div class="grid gap-4 md:grid-cols-[1.4fr_1fr]">
  <MockFrame>
    <div class={BAR}><span class="font-mono text-[12px]">events.sql</span></div>
    <pre class="px-4 py-4 font-mono text-[12px] leading-6">SELECT * FROM events
WHERE occurred_at &gt; '2026-01-01';</pre>
    <div class="flex items-center gap-3 border-t bg-surface-subtle px-4 py-3">
      <span class="text-[12px] tabular-nums">{m.home_mock_streaming({ count: count(12400) })}</span>
      <span class="h-1.5 flex-1 rounded-full bg-muted">
        <span class="site-grow block h-full w-1/4 rounded-full bg-foreground"></span>
      </span>
      <span class={BUTTON}><SquareIcon class="size-3" />{m.pv_query_stop()}</span>
    </div>
  </MockFrame>

  <MockFrame class="self-start">
    <div class={BAR}><span class="font-medium">{m.pv_query_plan()}</span></div>
    <ul class="site-stagger divide-y font-mono text-[12px]">
      {#each plan as step, index (step.node)}
        <li style:--i={index} class="flex items-center gap-2 px-4 py-2.5">
          <span style:padding-left="{step.depth * 16}px">{step.node}</span>
          <span class="ml-auto text-text-secondary tabular-nums">{step.ms} ms</span>
        </li>
      {/each}
    </ul>
    <p class="border-t px-4 py-3 text-[12px] text-text-secondary">{m.pv_query_plan_note()}</p>
  </MockFrame>
</div>
