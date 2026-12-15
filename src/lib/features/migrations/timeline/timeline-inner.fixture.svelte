<script lang="ts">
  import type { MigrationResponse } from "#lib/api/index.ts";
  import type { Access } from "#lib/domain/access/can.ts";
  import type { LeaseView } from "#lib/domain/migrations/actions.ts";
  import Timeline from "./Timeline.svelte";
  import { timelineRows } from "./rows.svelte.ts";

  let {
    workspaceId,
    connectionId,
    seed,
    access,
    lease,
  }: {
    workspaceId: string;
    connectionId: string;
    seed: MigrationResponse[];
    access: { apply: Access; create: Access; revert: Access };
    lease: LeaseView;
  } = $props();

  // Task ids the flow reported, for specs to read.
  const queued: string[] = [];
  let tableName = $state<string | null>(null);
  const timeline = timelineRows(() => ({
    workspaceId,
    connectionId,
    tableName,
    seed: { data: seed, loadedAt: Date.now() },
  }));
</script>

<Timeline
  {workspaceId}
  {connectionId}
  {timeline}
  {tableName}
  ontablechange={(table) => (tableName = table)}
  {access}
  {lease}
  onqueued={(taskId) => queued.push(taskId)}
/>
