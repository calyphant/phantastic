<script lang="ts">
  import RevertPage from "#lib/features/migrations/revert/RevertPage.svelte";
  import type { PageProps } from "./$types";

  // The Revert page (Phase 6 task 71, D29). The policy and the role come from the section's
  // loads; the rows and the branch tree are read by the page itself, like the Branches page.

  let { data }: PageProps = $props();
</script>

<RevertPage
  workspaceId={data.workspaceId}
  connectionId={data.connection.id}
  policy={data.policy.ok ? data.policy.data.effective_policy : undefined}
  role={data.role}
/>
