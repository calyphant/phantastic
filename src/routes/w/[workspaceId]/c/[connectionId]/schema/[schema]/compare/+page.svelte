<script lang="ts">
  import { useConnection } from "#lib/features/connections/overview/queries.svelte.ts";
  import Compare from "#lib/features/schema/compare/Compare.svelte";
  import type { PageProps } from "./$types";

  // Compare (Phase 5 tasks 76 to 80). Keyed on the connection and schema so a switch starts from
  // an empty form and the old run's poll is torn down.

  let { data }: PageProps = $props();
  const live = useConnection(() => ({
    workspaceId: data.workspaceId,
    connection: data.connection,
    loadedAt: data.connectionLoadedAt,
  }));
</script>

{#key `${data.connection.id}:${data.schema}`}
  <Compare
    workspaceId={data.workspaceId}
    connection={live.current}
    role={data.role}
    guest={data.access === "guest"}
    impersonating={data.impersonating}
    schema={data.schema}
  />
{/key}
