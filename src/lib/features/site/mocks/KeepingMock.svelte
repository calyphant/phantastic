<script lang="ts">
  import CircleCheckIcon from "@lucide/svelte/icons/circle-check";
  import DatabaseIcon from "@lucide/svelte/icons/database";
  import HardDriveIcon from "@lucide/svelte/icons/hard-drive";
  import LoaderCircleIcon from "@lucide/svelte/icons/loader-circle";
  import StatusBadge from "#lib/components/badges/StatusBadge.svelte";
  import { m } from "#paraglide/messages.js";
  import { gigabytes } from "./format.ts";
  import MockFrame from "./MockFrame.svelte";

  // Backups and connections together: backups that were restored for real in a drill, kept in the
  // workspace's own bucket, and a sleeping database given time to wake.
  const backups = [
    { when: m.home_mock_today, size: 4.2, drilled: true },
    { when: m.home_mock_yesterday, size: 4.1, drilled: false },
    { when: m.home_mock_two_days, size: 4.1, drilled: true },
  ];
</script>

<div class="grid gap-4 md:grid-cols-[1.3fr_1fr]">
  <MockFrame>
    <div class="flex items-center gap-2 border-b px-4 py-3">
      <span class="font-medium">{m.home_mock_backups()}</span>
      <span class="ml-auto inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs">
        <HardDriveIcon class="size-3" />{m.home_mock_your_bucket()}
      </span>
    </div>
    <ul class="site-stagger divide-y">
      {#each backups as backup, index (backup.when)}
        <li style:--i={index} class="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-4 py-3">
          <span>{backup.when()}</span>
          <span class="font-mono text-[12px] text-text-secondary">{gigabytes(backup.size)}</span>
          <span class="ml-auto flex items-center gap-2">
            {#if backup.drilled}
              <span class="inline-flex items-center gap-1 text-xs text-text-secondary">
                <CircleCheckIcon class="size-3.5 text-success" />{m.home_mock_drill_passed()}
              </span>
            {/if}
            <StatusBadge kind="backup" value="completed" />
          </span>
        </li>
      {/each}
    </ul>
  </MockFrame>

  <MockFrame class="self-start">
    <div class="flex items-center gap-2 border-b px-4 py-3">
      <DatabaseIcon class="size-3.5 text-text-secondary" />
      <span class="font-medium">production</span>
      <span class="rounded border px-1.5 py-0.5 text-[11px] text-text-secondary">Neon</span>
      <span class="ml-auto"><StatusBadge kind="connection" value="sleeping" /></span>
    </div>
    <div class="space-y-3 p-4">
      <p class="inline-flex items-center gap-1.5 text-text-secondary">
        <CircleCheckIcon class="size-3.5 text-success" />{m.home_mock_tested()}
      </p>
      <p class="flex items-center gap-2 rounded-md border bg-surface-subtle px-3 py-2">
        <LoaderCircleIcon class="size-3.5 animate-spin text-info motion-reduce:animate-none" />
        {m.home_mock_waking()}
      </p>
    </div>
  </MockFrame>
</div>
