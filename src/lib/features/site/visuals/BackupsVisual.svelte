<script lang="ts">
  import CameraIcon from "@lucide/svelte/icons/camera";
  import CheckIcon from "@lucide/svelte/icons/check";
  import CircleCheckIcon from "@lucide/svelte/icons/circle-check";
  import HardDriveIcon from "@lucide/svelte/icons/hard-drive";
  import { m } from "#paraglide/messages.js";
  import MockFrame from "../mocks/MockFrame.svelte";
  import { BAR, PRIMARY } from "./parts.ts";

  // Backups: kept in the workspace's own bucket and proven by a real restore, then brought back a
  // few tables at a time with a snapshot taken first.
  const tables = [
    { name: "orders", picked: true },
    { name: "invoices", picked: true },
    { name: "users", picked: false },
    { name: "events", picked: false },
  ];
</script>

<div class="grid gap-4 md:grid-cols-[1fr_1.1fr]">
  <MockFrame class="self-start">
    <div class={BAR}>
      <HardDriveIcon class="size-3.5 text-text-secondary" />
      <span class="font-medium">{m.pv_backup_storage()}</span>
    </div>
    <div class="space-y-3 p-4">
      <p class="rounded-md border bg-surface-subtle px-3 py-2 font-mono text-[12px]">
        s3://acme-backups/production
      </p>
      <p class="inline-flex items-center gap-1.5 text-text-secondary">
        <CircleCheckIcon class="size-3.5 text-success" />{m.home_mock_drill_passed()}
      </p>
    </div>
  </MockFrame>

  <MockFrame>
    <div class={BAR}>
      <span class="font-medium">{m.pv_backup_restore()}</span>
      <span class="ml-auto text-[12px] text-text-secondary">{m.home_mock_today()}</span>
    </div>
    <ul class="site-stagger divide-y">
      {#each tables as table, index (table.name)}
        <li style:--i={index} class="flex items-center gap-3 px-4 py-2.5">
          <span
            class="grid size-4 place-items-center rounded border {table.picked
              ? 'border-primary bg-primary text-primary-foreground'
              : ''}"
          >
            {#if table.picked}<CheckIcon class="size-3" />{/if}
          </span>
          <span class="font-mono text-[12px]">{table.name}</span>
        </li>
      {/each}
    </ul>
    <div class="flex items-center gap-2 border-t bg-surface-subtle px-4 py-3">
      <CameraIcon class="size-3.5 text-text-secondary" />
      <span class="text-[12px] text-text-secondary">{m.pv_backup_snapshot()}</span>
      <span class="ml-auto {PRIMARY}">{m.pv_backup_go()}</span>
    </div>
  </MockFrame>
</div>
