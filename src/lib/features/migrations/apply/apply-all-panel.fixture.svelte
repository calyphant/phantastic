<script lang="ts">
  import { QueryClientProvider } from "@tanstack/svelte-query";
  import type { MigrationResponse } from "#lib/api/index.ts";
  import type { RowContext } from "#lib/domain/migrations/actions.ts";
  import { createQueryClient } from "#lib/features/query/client.ts";
  import type { FlowStep } from "./apply-flow.svelte.ts";
  import ApplyAllPanel from "./ApplyAllPanel.svelte";

  // The Apply all panel alone, as the timeline's slide-in panel holds it.

  let {
    workspaceId,
    connectionId,
    pending,
    hasMore = false,
    ctx,
    settled = [],
  }: {
    workspaceId: string;
    connectionId: string;
    pending: MigrationResponse[];
    hasMore?: boolean;
    ctx: RowContext;
    settled?: { step: FlowStep; ids: string[] }[];
  } = $props();
  const client = createQueryClient();
</script>

<QueryClientProvider {client}>
  <ApplyAllPanel
    {workspaceId}
    {connectionId}
    {pending}
    {hasMore}
    {ctx}
    firstPendingId={null}
    onsettled={(step, ids) => settled.push({ step, ids })}
    onclose={() => {}}
  />
</QueryClientProvider>
