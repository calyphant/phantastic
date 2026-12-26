<script lang="ts">
  import { QueryClient, QueryClientProvider } from "@tanstack/svelte-query";
  import type { Client } from "#lib/api/index.ts";
  import AiPanel from "./AiPanel.svelte";
  import type { AiState } from "./state.svelte.ts";

  let {
    workspaceClient,
    accountClient,
    connectionId,
    ai,
    canRegister = false,
  }: {
    workspaceClient: Client;
    accountClient: Client;
    connectionId: string;
    ai: AiState;
    canRegister?: boolean;
  } = $props();

  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
</script>

<QueryClientProvider client={queryClient}>
  <AiPanel
    {workspaceClient}
    {accountClient}
    {connectionId}
    {ai}
    {canRegister}
    migrationHref={(id) => `/migrations/${id}`}
  />
</QueryClientProvider>
