<script lang="ts">
  import { QueryClientProvider } from "@tanstack/svelte-query";
  import type { MigrationResponse } from "#lib/api/index.ts";
  import { createQueryClient } from "#lib/features/query/client.ts";
  import type { FlowStep } from "#lib/features/migrations/apply/apply-flow.svelte.ts";
  import RollbackPanel from "./RollbackPanel.svelte";

  // The rollback panel alone, as the timeline's slide-in panel holds it. The settled steps are
  // collected so the spec can assert what the caller would patch.

  let {
    workspaceId,
    connectionId,
    row,
    settled = [],
  }: {
    workspaceId: string;
    connectionId: string;
    row: MigrationResponse;
    settled?: FlowStep[];
  } = $props();
  const client = createQueryClient();
</script>

<QueryClientProvider {client}>
  <RollbackPanel
    {workspaceId}
    {connectionId}
    {row}
    onsettled={(step) => settled.push(step)}
    onclose={() => {}}
  />
</QueryClientProvider>
