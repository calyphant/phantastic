<script lang="ts">
  import { QueryClientProvider } from "@tanstack/svelte-query";
  import type { MigrationResponse, SplitMigrationResponse } from "#lib/api/index.ts";
  import { createQueryClient } from "#lib/features/query/client.ts";
  import ResolvePanel, { type Resolved } from "./ResolvePanel.svelte";
  import SplitPanel from "./SplitPanel.svelte";

  // The Resolve or Split panel alone, as the detail page's slide-in panel holds it.

  let {
    workspaceId,
    connectionId,
    row,
    mode = "resolve",
    resolved = [],
    splits = [],
  }: {
    workspaceId: string;
    connectionId: string;
    row: MigrationResponse;
    mode?: "resolve" | "split";
    resolved?: Resolved[];
    splits?: SplitMigrationResponse[];
  } = $props();
  const client = createQueryClient();
</script>

<QueryClientProvider {client}>
  {#if mode === "resolve"}
    <ResolvePanel {workspaceId} {connectionId} {row} onresolved={(r) => resolved.push(r)} />
  {:else if row.statements}
    <SplitPanel
      {workspaceId}
      {connectionId}
      row={{ ...row, statements: row.statements }}
      onsplit={(r) => splits.push(r)}
    />
  {/if}
</QueryClientProvider>
