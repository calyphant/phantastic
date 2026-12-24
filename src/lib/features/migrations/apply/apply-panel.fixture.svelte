<script lang="ts">
  import { QueryClientProvider } from "@tanstack/svelte-query";
  import type { MigrationResponse } from "#lib/api/index.ts";
  import type { RowContext } from "#lib/domain/migrations/actions.ts";
  import { createQueryClient } from "#lib/features/query/client.ts";
  import type { FlowStep } from "./apply-flow.svelte.ts";
  import ApplyPanel from "./ApplyPanel.svelte";

  // The apply panel alone, as the timeline's slide-in panel holds it.

  let {
    workspaceId,
    connectionId,
    row,
    ctx,
    settled = [],
  }: {
    workspaceId: string;
    connectionId: string;
    row: MigrationResponse;
    ctx: RowContext;
    settled?: FlowStep[];
  } = $props();
  const client = createQueryClient();
</script>

<QueryClientProvider {client}>
  <ApplyPanel
    {workspaceId}
    {connectionId}
    {row}
    {ctx}
    firstPendingId={null}
    onsettled={(step) => settled.push(step)}
    onclose={() => {}}
  />
</QueryClientProvider>
