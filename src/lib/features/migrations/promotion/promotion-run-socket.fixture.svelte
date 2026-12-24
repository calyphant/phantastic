<script lang="ts">
  import { QueryClientProvider, type QueryClient } from "@tanstack/svelte-query";
  import type { PromotionRunResponse } from "#lib/api/index.ts";
  import PromotionRun from "./PromotionRun.svelte";

  // One promotion run's wizard on a query client the spec owns, so the spec's socket can
  // refetch the run the wizard reads. The run itself arrives as a prop, re-rendered when the
  // spec's query returns new data.

  let {
    client,
    workspaceId,
    run,
    targetSchema,
    onChanged,
  }: {
    client: QueryClient;
    workspaceId: string;
    run: PromotionRunResponse;
    targetSchema?: string | null;
    onChanged?: () => Promise<unknown>;
  } = $props();
</script>

<QueryClientProvider {client}>
  <PromotionRun
    {workspaceId}
    {run}
    targetSchema={targetSchema ?? null}
    role="admin"
    onChanged={onChanged ?? (async () => {})}
  />
</QueryClientProvider>
