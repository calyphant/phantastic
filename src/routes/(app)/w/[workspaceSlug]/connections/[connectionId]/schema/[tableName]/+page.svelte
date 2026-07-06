<!-- src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/schema/[tableName]/+page.svelte -->
<!-- This standalone schema editor has been superseded by the table workspace's Schema tab. -->
<script lang="ts">
  import { page } from "$app/stores";
  import { goto } from "$app/navigation";

  const slug = $derived(($page.data?.workspaceSlug as string) ?? "");
  const connId = $derived(($page.data?.connectionId as string) ?? "");
  const tableName = $derived(($page.params.tableName as string) ?? "");

  $effect(() => {
    if (slug && connId && tableName) {
      goto(`/w/${slug}/connections/${connId}/tables/${tableName}/schema/overview${$page.url.search}`, {
        replaceState: true,
      });
    }
  });
</script>
