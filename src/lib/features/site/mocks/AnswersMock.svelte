<script lang="ts">
  import LoaderCircleIcon from "@lucide/svelte/icons/loader-circle";
  import SparklesIcon from "@lucide/svelte/icons/sparkles";
  import { m } from "#paraglide/messages.js";
  import CountUp from "../CountUp.svelte";
  import MockFrame from "./MockFrame.svelte";

  // AI and query together: a question in plain words becomes SQL to review, and its results
  // arrive in pieces with a cancel that really stops the query.
  const results = [
    ["c_8f21", "ada@fintrac.ng", "2026-11-16"],
    ["c_8f3a", "musa@ledgerly.io", "2026-11-17"],
    ["c_8f47", "ife@corebank.ng", "2026-11-19"],
  ];
</script>

<MockFrame>
  <div class="flex items-center gap-2 border-b px-4 py-3">
    <SparklesIcon class="size-3.5 text-pulse" />
    <span class="font-medium">{m.home_mock_ask()}</span>
    <span class="ml-auto text-xs text-text-secondary">{m.home_mock_ai_note()}</span>
  </div>
  <div class="grid md:grid-cols-[1fr_1.2fr]">
    <div class="space-y-3 border-b p-4 md:border-r md:border-b-0">
      <p class="rounded-lg border border-pulse-border bg-pulse-subtle px-3 py-2.5">
        {m.home_mock_prompt()}
      </p>
      <pre
        class="rounded-md border bg-surface-subtle px-3 py-2.5 font-mono text-[12px] leading-relaxed"><span
          class="text-text-secondary">SELECT</span
        > c.id, c.email, c.created_at
<span class="text-text-secondary">FROM</span> customers c
<span class="text-text-secondary">WHERE</span> c.created_at &gt;= now() - interval '7 days'
  <span class="text-text-secondary">AND NOT EXISTS</span> (
    <span class="text-text-secondary">SELECT</span> 1 <span class="text-text-secondary">FROM</span
        > connections k
    <span class="text-text-secondary">WHERE</span> k.customer_id = c.id
  );</pre>
    </div>
    <div class="min-w-0 p-4">
      <div class="flex items-center gap-2">
        <LoaderCircleIcon class="size-3.5 animate-spin text-info motion-reduce:animate-none" />
        <CountUp value={1284} render={(formatted) => m.home_mock_streaming({ count: formatted })} />
        <span class="ml-auto rounded-md border px-2 py-1 text-xs font-medium"
          >{m.home_mock_cancel()}</span
        >
      </div>
      <table class="mt-3 w-full overflow-hidden rounded-md border text-left font-mono text-[12px]">
        <thead class="bg-surface-subtle text-[11px] text-muted-foreground">
          <tr>
            <th class="px-3 py-2 font-normal">id</th>
            <th class="px-3 py-2 font-normal">email</th>
            <th class="px-3 py-2 font-normal">created_at</th>
          </tr>
        </thead>
        <tbody class="site-stagger divide-y">
          {#each results as row, index (row[0])}
            <tr style:--i={index * 3}>
              {#each row as cell, index (index)}
                <td class="px-3 py-2">{cell}</td>
              {/each}
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
  </div>
</MockFrame>
