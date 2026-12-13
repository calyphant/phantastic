<script lang="ts">
  import { QueryClientProvider } from "@tanstack/svelte-query";
  import type {
    ConnectionResponse,
    MigrationEnvironmentListResponse,
    WorkspaceRole,
  } from "#lib/api/index.ts";
  import { createQueryClient } from "#lib/features/query/client.ts";
  import Environments from "./Environments.svelte";

  // The environments list alone, with a query client.

  let {
    workspaceId,
    role,
    environments,
    connections,
  }: {
    workspaceId: string;
    role: WorkspaceRole | null;
    environments: MigrationEnvironmentListResponse;
    connections: Pick<ConnectionResponse, "id" | "name">[];
  } = $props();
  const client = createQueryClient();
</script>

<QueryClientProvider {client}>
  <Environments {workspaceId} {role} {environments} {connections} />
</QueryClientProvider>
