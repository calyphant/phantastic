<script lang="ts">
  import { QueryClientProvider } from "@tanstack/svelte-query";
  import { createQueryClient } from "#lib/features/query/client.ts";
  import MembersCard from "./MembersCard.svelte";
  import PlanUsageCard from "./PlanUsageCard.svelte";
  import SummaryCards from "./SummaryCards.svelte";

  // The board's cards as the page mounts them, with nothing seeded: each reads on its own.
  let {
    workspaceId,
    guest = false,
    showStorage = false,
  }: { workspaceId: string; guest?: boolean; showStorage?: boolean } = $props();
  const client = createQueryClient();
</script>

<QueryClientProvider {client}>
  <div class="grid gap-4">
    {#if !guest}
      <SummaryCards {workspaceId} />
      <PlanUsageCard {workspaceId} {showStorage} showAiCredits={true} seeds={{}} />
    {/if}
    <MembersCard {workspaceId} userId={null} showInvites={false} showLink={!guest} />
  </div>
</QueryClientProvider>
