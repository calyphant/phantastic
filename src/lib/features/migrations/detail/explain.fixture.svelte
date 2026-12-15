<script lang="ts">
  import ExplainConflicts from "./ExplainConflicts.svelte";

  // Explain with AI alone, as the Conflicts tab holds it.
  let {
    workspaceId,
    connectionId,
    migrationId,
  }: { workspaceId: string; connectionId: string; migrationId: string } = $props();
</script>

<ExplainConflicts {workspaceId} {connectionId} {migrationId} />
