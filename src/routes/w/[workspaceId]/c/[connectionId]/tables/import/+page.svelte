<script lang="ts">
  import ImportWizard from "#lib/features/import/ImportWizard.svelte";
  import { m } from "#paraglide/messages.js";
  import type { PageProps } from "./$types";

  let { data }: PageProps = $props();
</script>

<svelte:head><title>{m.import_title()}</title></svelte:head>

{#key `${data.workspaceId}:${data.connection.id}`}
  <ImportWizard
    workspaceId={data.workspaceId}
    connection={data.connection}
    schemas={data.schemas}
    initialSchema={data.initialSchema}
    initialTable={data.initialTable}
    initialTables={data.initialTables}
    initialDetail={data.initialDetail}
    initialSchemaEpoch={data.initialSchemaEpoch}
    policy={data.policy}
    role={data.role}
    guest={data.access === "guest"}
    impersonating={data.impersonating}
  />
{/key}
