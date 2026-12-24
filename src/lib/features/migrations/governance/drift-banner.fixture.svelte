<script lang="ts">
  import { QueryClientProvider } from "@tanstack/svelte-query";
  import type { DriftStatusResponse } from "#lib/api/index.ts";
  import { Toaster } from "#lib/components/ui/sonner/index.ts";
  import type { Access } from "#lib/domain/access/can.ts";
  import { createQueryClient } from "#lib/features/query/client.ts";
  import DriftBanner from "./DriftBanner.svelte";

  // The drift banner alone, as the migrations layout and the connection overview hold it, with
  // a query client and the toaster. The marker shows when the banner's adoption callback fires.

  let {
    workspaceId,
    connectionId,
    drift,
    access,
  }: {
    workspaceId: string;
    connectionId: string;
    drift: DriftStatusResponse | null | undefined;
    access: Access;
  } = $props();
  const client = createQueryClient();
  let adopted = $state(false);
</script>

<QueryClientProvider {client}>
  <DriftBanner {workspaceId} {connectionId} {drift} {access} onAdopted={() => (adopted = true)} />
  {#if adopted}<p data-testid="adopted-called">adopted</p>{/if}
  <Toaster />
</QueryClientProvider>
