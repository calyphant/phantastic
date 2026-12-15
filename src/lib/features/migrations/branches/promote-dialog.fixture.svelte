<script lang="ts">
  import { QueryClientProvider } from "@tanstack/svelte-query";
  import type { MigrationSeriesResponse, PromotionRunResponse } from "#lib/api/index.ts";
  import { createQueryClient } from "#lib/features/query/client.ts";
  import PromoteDialog from "./PromoteDialog.svelte";

  // The promote dialog alone, with a query client. The caller captures the run instead of
  // navigating, so the spec can assert the body and the created run.

  let {
    workspaceId,
    connectionId,
    series,
    onCreated,
  }: {
    workspaceId: string;
    connectionId: string;
    series: MigrationSeriesResponse;
    onCreated?: (run: PromotionRunResponse) => void;
  } = $props();
  const client = createQueryClient();
</script>

<QueryClientProvider {client}>
  <PromoteDialog {workspaceId} {connectionId} {series} {onCreated} />
</QueryClientProvider>
