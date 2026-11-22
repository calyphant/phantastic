<script lang="ts">
  import ClockIcon from "@lucide/svelte/icons/clock";
  import KeyRoundIcon from "@lucide/svelte/icons/key-round";
  import LinkIcon from "@lucide/svelte/icons/link";
  import UsersIcon from "@lucide/svelte/icons/users";
  import { m } from "#paraglide/messages.js";
  import MockFrame from "./MockFrame.svelte";

  // Schema and tables together: a table's columns with a change queued, and a row edit that
  // stopped instead of writing over a teammate's newer value.
  const columns = [
    { name: "id", type: "bigint", key: "pk" },
    { name: "customer_id", type: "bigint", key: "fk" },
    { name: "status", type: "order_status", key: null },
    { name: "total", type: "numeric(10,2)", key: null },
    { name: "created_at", type: "timestamptz", key: null },
  ] as const;
</script>

<div class="grid gap-4 md:grid-cols-[1.1fr_1fr]">
  <MockFrame>
    <div class="flex items-center gap-2 border-b px-4 py-3">
      <span class="font-medium">orders</span>
      <span class="text-muted-foreground">{m.home_mock_columns()}</span>
    </div>
    <ul class="site-stagger divide-y">
      {#each columns as column, index (column.name)}
        <li class="flex items-center gap-3 px-4 py-2.5" style:--i={index}>
          <span class="w-4 text-dv-column">
            {#if column.key === "pk"}<KeyRoundIcon class="size-3.5" />{/if}
            {#if column.key === "fk"}<LinkIcon class="size-3.5" />{/if}
          </span>
          <span class="font-mono">{column.name}</span>
          <span class="ml-auto font-mono text-[12px] text-text-secondary">{column.type}</span>
        </li>
      {/each}
      <li
        style:--i={columns.length}
        class="flex items-center gap-3 border-l-2 border-l-warning bg-warning-subtle px-4 py-2.5"
      >
        <ClockIcon class="size-3.5 text-warning" />
        <span>{m.home_mock_pending()}</span>
      </li>
    </ul>
  </MockFrame>

  <MockFrame class="self-start">
    <div class="flex items-center gap-2 border-b px-4 py-3">
      <UsersIcon class="size-3.5 text-text-secondary" />
      <span class="font-medium">{m.home_mock_conflict_title()}</span>
    </div>
    <div class="space-y-3 p-4">
      <p class="text-text-secondary">{m.home_mock_conflict_body()}</p>
      <div
        class="grid grid-cols-[auto_1fr_1fr] overflow-hidden rounded-md border font-mono text-[12px]"
      >
        <span class="border-b bg-surface-subtle px-3 py-2 text-muted-foreground">status</span>
        <span class="border-b border-l bg-surface-subtle px-3 py-2 font-sans text-muted-foreground"
          >{m.home_mock_yours()}</span
        >
        <span class="border-b border-l bg-surface-subtle px-3 py-2 font-sans text-muted-foreground"
          >{m.home_mock_now()}</span
        >
        <span class="px-3 py-2"></span>
        <span class="border-l px-3 py-2 line-through decoration-text-secondary">shipped</span>
        <span class="border-l px-3 py-2 font-medium">refunded</span>
      </div>
      <div class="flex gap-2">
        <span class="rounded-md border px-3 py-1.5 font-medium">{m.home_mock_keep_theirs()}</span>
        <span class="rounded-md bg-primary px-3 py-1.5 font-medium text-primary-foreground"
          >{m.home_mock_review()}</span
        >
      </div>
    </div>
  </MockFrame>
</div>
