<!-- src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/tables/[tableName]/+page.svelte -->
<script lang="ts">
  import { page } from "$app/stores";
  import DataTab from "$lib/components/DataTab.svelte";

  const conn = $derived($page.data?.connection);
  const slug = $derived(($page.data?.workspaceSlug as string) ?? "");
  const connId = $derived(($page.data?.connectionId as string) ?? "");
  const tableName = $derived(($page.params.tableName as string) ?? "");
  const isReadOnly = $derived(conn?.capabilities?.privileges?.is_read_only === true);
  const schemaName = $derived(($page.url.searchParams.get("schema") as string) ?? "public");
</script>

<DataTab {connId} {tableName} {slug} {isReadOnly} {schemaName} />
