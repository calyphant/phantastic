<script lang="ts">
  import CircleCheckIcon from "@lucide/svelte/icons/circle-check";
  import DatabaseIcon from "@lucide/svelte/icons/database";
  import StatusBadge from "#lib/components/badges/StatusBadge.svelte";
  import { m } from "#paraglide/messages.js";
  import MockFrame from "../mocks/MockFrame.svelte";
  import { BAR } from "./parts.ts";

  // Connections: a new one proven step by step before anything is saved, and the workspace's
  // connections each saying whether they are up, asleep or out of reach.
  const checks = [m.pv_conn_reach, m.pv_conn_tls, m.pv_conn_role, m.pv_conn_host];
  const connections = [
    { name: "production", host: "Neon", status: "active" },
    { name: "staging", host: "Supabase", status: "sleeping" },
    { name: "analytics", host: "Amazon RDS", status: "unreachable" },
  ] as const;
</script>

<div class="grid gap-4 md:grid-cols-[1fr_1.2fr]">
  <MockFrame class="self-start">
    <div class={BAR}><span class="font-medium">{m.pv_conn_title()}</span></div>
    <div class="space-y-3 p-4">
      <p class="rounded-md border bg-surface-subtle px-3 py-2 font-mono text-[12px]">
        ep-calm-river.eu-west-2.aws.neon.tech
      </p>
      <ul class="site-stagger space-y-2">
        {#each checks as check, index (index)}
          <li style:--i={index} class="flex items-center gap-2">
            <CircleCheckIcon class="size-3.5 text-success" />{check()}
          </li>
        {/each}
      </ul>
    </div>
  </MockFrame>

  <MockFrame>
    <div class={BAR}><span class="font-medium">{m.home_mock_connections()}</span></div>
    <ul class="divide-y">
      {#each connections as connection (connection.name)}
        <li class="flex items-center gap-2.5 px-4 py-3">
          <DatabaseIcon class="size-3.5 text-text-secondary" />
          <span>{connection.name}</span>
          <span class="rounded border px-1.5 py-0.5 text-[11px] text-text-secondary"
            >{connection.host}</span
          >
          <span class="ml-auto"><StatusBadge kind="connection" value={connection.status} /></span>
        </li>
      {/each}
    </ul>
  </MockFrame>
</div>
