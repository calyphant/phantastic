<script lang="ts">
  import { QueryClientProvider } from "@tanstack/svelte-query";
  import type { WorkspaceRole } from "#lib/api/index.ts";
  import { createQueryClient } from "#lib/features/query/client.ts";
  import { teamLimits } from "#lib/testing/api/fixtures/teams.ts";
  import InviteDialog from "./InviteDialog.svelte";

  let { workspaceId, myRole }: { workspaceId: string; myRole: WorkspaceRole } = $props();
  const client = createQueryClient();
</script>

<QueryClientProvider {client}>
  <InviteDialog {workspaceId} {myRole} members={4} limits={teamLimits} canChangePlan={false} />
</QueryClientProvider>
