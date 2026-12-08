<script lang="ts">
  import { QueryClientProvider } from "@tanstack/svelte-query";
  import { Toaster } from "#lib/components/ui/sonner/index.ts";
  import type { Access } from "#lib/domain/access/can.ts";
  import type { LeaseView } from "#lib/domain/migrations/actions.ts";
  import type { MigrationResponse } from "#lib/api/index.ts";
  import { createQueryClient } from "#lib/features/query/client.ts";
  import Inner from "./timeline-inner.fixture.svelte";

  // The Timeline as its page mounts it, with a query client and the toaster.

  let props: {
    workspaceId: string;
    connectionId: string;
    seed: MigrationResponse[];
    access: { apply: Access; create: Access; revert: Access };
    lease: LeaseView;
  } = $props();
  const client = createQueryClient();
</script>

<QueryClientProvider {client}>
  <Inner {...props} />
  <Toaster />
</QueryClientProvider>
