<script lang="ts">
  import { QueryClientProvider } from "@tanstack/svelte-query";
  import type { GovernancePolicyResponse, WorkspaceRole } from "#lib/api/index.ts";
  import { createQueryClient } from "#lib/features/query/client.ts";
  import RevertPage from "./RevertPage.svelte";

  // The Revert page alone, with a query client. The policy and role come in as props, so the
  // spec can hide each path in turn.

  let {
    workspaceId,
    connectionId,
    policy,
    role,
  }: {
    workspaceId: string;
    connectionId: string;
    policy: GovernancePolicyResponse | null | undefined;
    role: WorkspaceRole | null;
  } = $props();
  const client = createQueryClient();
</script>

<QueryClientProvider {client}>
  <RevertPage {workspaceId} {connectionId} {policy} {role} />
</QueryClientProvider>
