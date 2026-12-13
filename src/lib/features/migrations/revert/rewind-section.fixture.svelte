<script lang="ts">
  import { QueryClientProvider } from "@tanstack/svelte-query";
  import type { MigrationResponse } from "#lib/api/index.ts";
  import { createQueryClient } from "#lib/features/query/client.ts";
  import RewindSection from "./RewindSection.svelte";

  // The rewind section alone. The applied rows and reloads are collected so the spec can assert
  // the new rewind migration reaches the caller and the timeline reloads after it applies.

  let {
    workspaceId,
    connectionId,
    row,
    isAdmin = true,
    applied = [],
    reloads = [],
  }: {
    workspaceId: string;
    connectionId: string;
    row: MigrationResponse;
    isAdmin?: boolean;
    applied?: MigrationResponse[][];
    reloads?: number[];
  } = $props();
  const client = createQueryClient();
</script>

<QueryClientProvider {client}>
  <RewindSection
    {workspaceId}
    {connectionId}
    target={row}
    {isAdmin}
    backupFreshnessMinutes={null}
    onApplied={(rows) => applied.push(rows)}
    onReload={() => reloads.push(1)}
  />
</QueryClientProvider>
