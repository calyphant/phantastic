<script lang="ts">
  import { page } from "$app/state";
  import CompareBranches from "#lib/features/migrations/branches/CompareBranches.svelte";
  import type { PageProps } from "./$types";

  // The compare route (Phase 6 task 61, D25): ?source= and ?target= name the two branches.
  const { data }: PageProps = $props();
  const sourceId = $derived(page.url.searchParams.get("source"));
  const targetId = $derived(page.url.searchParams.get("target"));
</script>

<CompareBranches
  workspaceId={data.workspaceId}
  connectionId={data.connection.id}
  {sourceId}
  {targetId}
  role={data.role}
/>
