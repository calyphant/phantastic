<script lang="ts">
  import { QueryClientProvider } from "@tanstack/svelte-query";
  import { createQueryClient } from "#lib/features/query/client.ts";
  import CompareBranches from "./CompareBranches.svelte";

  // The branch compare view alone, with a query client.

  let {
    workspaceId,
    connectionId,
    sourceId,
    targetId,
    role,
  }: {
    workspaceId: string;
    connectionId: string;
    sourceId: string | null;
    targetId: string | null;
    role: "owner" | "admin" | "editor" | "viewer";
  } = $props();
  const client = createQueryClient();
</script>

<QueryClientProvider {client}>
  <CompareBranches {workspaceId} {connectionId} {sourceId} {targetId} {role} />
</QueryClientProvider>
