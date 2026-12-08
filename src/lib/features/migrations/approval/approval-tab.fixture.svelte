<script lang="ts">
  import { QueryClientProvider } from "@tanstack/svelte-query";
  import { createQueryClient } from "#lib/features/query/client.ts";
  import ApprovalTab from "./ApprovalTab.svelte";

  // The Approval tab alone, as the detail page holds it.

  let props: {
    workspaceId: string;
    connectionId: string;
    migrationId: string;
    userId: string | null;
    editor: boolean;
    admin: boolean;
    selfApprovalAllowed: boolean;
  } = $props();
  const client = createQueryClient();
</script>

<QueryClientProvider {client}>
  <ApprovalTab {...props} />
</QueryClientProvider>
