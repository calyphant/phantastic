<script lang="ts">
  import ImportWizard from "#lib/features/import/ImportWizard.svelte";
  import { m } from "#paraglide/messages.js";
  import type { PageProps } from "./$types";

  let { data }: PageProps = $props();
</script>

<svelte:head><title>{m.import_title()}</title></svelte:head>

{#key `${data.workspaceId}:${data.connection.id}:${data.initialSchema}:${data.initialTable}`}
  <ImportWizard
    workspaceId={data.workspaceId}
    connection={data.connection}
    schemas={data.schemas}
    schemasError={data.schemasError}
    initialSchema={data.initialSchema}
    initialTable={data.initialTable}
    initialTables={data.initialTables}
    tablesError={data.tablesError}
    initialDetail={data.initialDetail}
    initialSensitiveColumns={data.initialSensitiveColumns}
    initialSchemaEpoch={data.initialSchemaEpoch}
    policy={data.policy}
    role={data.role}
    guest={data.access === "guest"}
    impersonating={data.impersonating}
  />
{/key}
