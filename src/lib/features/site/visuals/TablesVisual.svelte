<script lang="ts">
  import CircleAlertIcon from "@lucide/svelte/icons/circle-alert";
  import LayersIcon from "@lucide/svelte/icons/layers";
  import { m } from "#paraglide/messages.js";
  import { count } from "../mocks/format.ts";
  import MockFrame from "../mocks/MockFrame.svelte";
  import { AVATAR, BAR, PRIMARY } from "./parts.ts";

  // Tables: live rows edited in place with a teammate on one of them, a bulk edit that lands whole,
  // and a refusal pointed at the column that caused it.
  const rows = [
    { id: 1041, name: "Adaeze Okafor", plan: "team", editing: null },
    { id: 1042, name: "Kelechi Musa", plan: "explorer", editing: "KM" },
    { id: 1043, name: "Temi Ade", plan: "business", editing: null },
    { id: 1044, name: "Bola Eze", plan: "explorer", editing: null },
  ];
</script>

<div class="grid gap-4 md:grid-cols-[1.4fr_1fr]">
  <MockFrame>
    <div class={BAR}>
      <span class="font-medium">customers</span>
      <span class="text-text-secondary">{m.home_mock_rows({ count: count(4812) })}</span>
    </div>
    <div class="grid grid-cols-[64px_1fr_96px_32px] text-[12px]">
      {#each ["id", "name", "plan", ""] as head (head)}
        <span class="border-b bg-surface-subtle px-3 py-2 font-mono text-text-secondary"
          >{head}</span
        >
      {/each}
      {#each rows as row, index (row.id)}
        <span class="border-b px-3 py-2.5 font-mono text-text-secondary">{row.id}</span>
        <span class="border-b px-3 py-2.5">{row.name}</span>
        <span
          class="border-b px-3 py-2.5 font-mono {index === 0
            ? 'bg-surface ring-2 ring-primary ring-inset'
            : ''}">{row.plan}</span
        >
        <span class="grid place-items-center border-b">
          {#if row.editing}<span class={AVATAR}>{row.editing}</span>{/if}
        </span>
      {/each}
    </div>
  </MockFrame>

  <div class="space-y-4">
    <MockFrame>
      <div class={BAR}>
        <LayersIcon class="size-3.5 text-text-secondary" />
        <span class="font-medium">{m.pv_tables_bulk()}</span>
      </div>
      <div class="flex items-center gap-2 p-4">
        <span class="text-text-secondary">{m.pv_tables_all_or_none()}</span>
        <span class="ml-auto {PRIMARY}">{m.pv_apply()}</span>
      </div>
    </MockFrame>
    <MockFrame class="flex gap-2.5 border-l-2 border-l-destructive p-4">
      <CircleAlertIcon class="mt-0.5 size-4 shrink-0 text-destructive" />
      <span>
        <span class="block font-mono text-[12px]">email</span>
        <span class="text-text-secondary">{m.pv_tables_refused()}</span>
      </span>
    </MockFrame>
  </div>
</div>
