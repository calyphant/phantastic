<script lang="ts">
  import GitBranchIcon from "@lucide/svelte/icons/git-branch";
  import UserCheckIcon from "@lucide/svelte/icons/user-check";
  import StatusBadge from "#lib/components/badges/StatusBadge.svelte";
  import { m } from "#paraglide/messages.js";
  import MockFrame from "./MockFrame.svelte";

  // Migrations and monitoring together: a history with one change waiting on a reviewer, and a
  // health score whose finding comes with a fix.
  const migrations = [
    { version: "0014", label: "add_discount_code", status: "needs-review" },
    { version: "0013", label: "orders_status_index", status: "applied" },
    { version: "0012", label: "split_customer_name", status: "applied" },
    { version: "0011", label: "drop_legacy_flags", status: "applied" },
  ];
  const categories = [
    { label: m.home_mock_cat_performance, value: 92 },
    { label: m.home_mock_cat_storage, value: 78 },
    { label: m.home_mock_connections, value: 95 },
    { label: m.home_mock_cat_maintenance, value: 71 },
  ];
</script>

<div class="grid gap-4 md:grid-cols-[1.3fr_1fr]">
  <MockFrame>
    <div class="flex items-center gap-2 border-b px-4 py-3">
      <span class="font-medium">{m.home_mock_migrations()}</span>
      <span
        class="ml-auto inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-mono text-[12px]"
      >
        <GitBranchIcon class="size-3" />main
      </span>
    </div>
    <ol class="site-stagger divide-y">
      {#each migrations as migration, index (migration.version)}
        <li class="flex items-center gap-3 px-4 py-3" style:--i={index}>
          <span class="relative grid w-3 justify-items-center">
            <span
              class={[
                "size-2.5 rounded-full border-2",
                index === 0 ? "border-warning bg-surface" : "border-success bg-success",
              ]}
            ></span>
          </span>
          <span class="font-mono text-[12px] text-muted-foreground tabular-nums"
            >{migration.version}</span
          >
          <span class="truncate font-mono">{migration.label}</span>
          <span class="ml-auto shrink-0"
            ><StatusBadge kind="migration" value={migration.status} /></span
          >
        </li>
      {/each}
      <li class="flex items-center gap-2 bg-surface-subtle px-4 py-2.5 text-text-secondary">
        <UserCheckIcon class="size-3.5" />{m.home_mock_approval()}
      </li>
    </ol>
  </MockFrame>

  <MockFrame class="self-start">
    <div class="flex items-center gap-2 border-b px-4 py-3">
      <span class="font-medium">{m.home_mock_health()}</span>
      <span class="ml-auto text-2xl font-semibold tracking-tight tabular-nums">86</span>
    </div>
    <ul class="space-y-3 p-4">
      {#each categories as category (category.label)}
        <li class="grid grid-cols-[1fr_auto] items-center gap-x-3 gap-y-1.5">
          <span class="text-text-secondary">{category.label()}</span>
          <span class="font-mono text-[12px] tabular-nums">{category.value}</span>
          <span class="col-span-2 h-1.5 overflow-hidden rounded-full bg-muted">
            <span
              class="site-grow block h-full rounded-full bg-primary"
              style:width="{category.value}%"
            ></span>
          </span>
        </li>
      {/each}
    </ul>
    <div class="flex items-center gap-2 border-t px-4 py-3">
      <span class="size-1.5 rounded-full bg-warning"></span>
      <span>{m.home_mock_finding()}</span>
      <span class="ml-auto rounded-md border px-2 py-1 text-xs font-medium"
        >{m.home_mock_preview_fix()}</span
      >
    </div>
  </MockFrame>
</div>
