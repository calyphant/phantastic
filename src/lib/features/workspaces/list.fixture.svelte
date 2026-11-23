<script lang="ts">
  import { createQuery, QueryClientProvider } from "@tanstack/svelte-query";
  import type { WorkspaceSummary } from "#lib/api/index.ts";
  import { createQueryClient } from "#lib/features/query/client.ts";
  import type { RouteId } from "#lib/features/shell/routes.ts";
  import { workspacesKeys } from "./keys.ts";
  import WorkspaceList from "./WorkspaceList.svelte";

  // The list as the page renders it: from the cached query, so a removal shows at once.
  let { workspaces, pages }: { workspaces: WorkspaceSummary[]; pages: ReadonlySet<RouteId> } =
    $props();
  const client = createQueryClient();
  const list = createQuery(
    () => ({
      queryKey: workspacesKeys.list(),
      queryFn: async () => workspaces,
      initialData: workspaces,
      staleTime: Infinity,
    }),
    () => client
  );
</script>

<QueryClientProvider {client}>
  <WorkspaceList workspaces={list.data} {pages} />
</QueryClientProvider>
