<script lang="ts">
  import { QueryClientProvider } from "@tanstack/svelte-query";
  import { createQueryClient } from "#lib/features/query/client.ts";
  import AccountMenu from "./AccountMenu.svelte";
  import WorkspaceSwitcher from "./WorkspaceSwitcher.svelte";

  // The header controls with the query client a layout provides.
  let { workspaceId, name }: { workspaceId: string; name: string } = $props();
  const client = createQueryClient();
</script>

<QueryClientProvider {client}>
  <WorkspaceSwitcher {workspaceId} {name} />
  <AccountMenu name="Ada Lovelace" email="ada@example.com" staff />
</QueryClientProvider>
