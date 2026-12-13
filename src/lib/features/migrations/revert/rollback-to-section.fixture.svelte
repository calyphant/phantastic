<script lang="ts">
  import { QueryClientProvider } from "@tanstack/svelte-query";
  import type { MigrationResponse } from "#lib/api/index.ts";
  import { createQueryClient } from "#lib/features/query/client.ts";
  import RollbackToSection from "./RollbackToSection.svelte";

  // The rollback-to section alone. The applied rows are collected so the spec can assert the
  // answer's list reaches the caller that patches each row.

  let {
    workspaceId,
    connectionId,
    row,
    isAdmin = true,
    applied = [],
  }: {
    workspaceId: string;
    connectionId: string;
    row: MigrationResponse;
    isAdmin?: boolean;
    applied?: MigrationResponse[][];
  } = $props();
  const client = createQueryClient();
</script>

<QueryClientProvider {client}>
  <RollbackToSection
    {workspaceId}
    {connectionId}
    target={row}
    {isAdmin}
    onApplied={(rows) => applied.push(rows)}
  />
</QueryClientProvider>
