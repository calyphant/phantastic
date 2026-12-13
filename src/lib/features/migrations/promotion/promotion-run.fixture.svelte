<script lang="ts">
  import { QueryClientProvider } from "@tanstack/svelte-query";
  import type { PromotionRunResponse, WorkspaceRole } from "#lib/api/index.ts";
  import { createQueryClient } from "#lib/features/query/client.ts";
  import PromotionRun from "./PromotionRun.svelte";

  // One promotion run's wizard alone, with a query client. The steps' reads go through the
  // spec worker, and a step's change re-renders with the run the test hands back.

  let {
    workspaceId,
    run,
    targetSchema,
    role,
    onChanged,
  }: {
    workspaceId: string;
    run: PromotionRunResponse;
    targetSchema?: string | null;
    role?: WorkspaceRole | null;
    onChanged?: () => Promise<unknown>;
  } = $props();
  const client = createQueryClient();
</script>

<QueryClientProvider {client}>
  <PromotionRun
    {workspaceId}
    {run}
    targetSchema={targetSchema ?? null}
    role={role ?? "admin"}
    onChanged={onChanged ?? (async () => {})}
  />
</QueryClientProvider>
