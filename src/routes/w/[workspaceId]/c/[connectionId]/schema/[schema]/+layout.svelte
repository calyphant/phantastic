<script lang="ts">
  import type { Snippet } from "svelte";
  import { goto } from "$app/navigation";
  import { page } from "$app/state";
  import PageHeader from "#lib/components/page/PageHeader.svelte";
  import SchemaSelect from "#lib/features/schema/SchemaSelect.svelte";
  import SchemaTabs from "#lib/features/schema/SchemaTabs.svelte";
  import { pathOf } from "#lib/features/shell/routes.ts";
  import { m } from "#paraglide/messages.js";
  import type { LayoutProps } from "./$types";

  // The Schema section (Phase 5 task 19): the schema chooser, which accepts any name Postgres
  // allows (D2), and the section's tabs. A choice keeps `?view=` so the same view opens.

  let { data, children }: LayoutProps & { children: Snippet } = $props();

  function choose(schema: string) {
    const view = page.url.searchParams.get("view");
    const path = pathOf("/w/[workspaceId]/c/[connectionId]/schema/[schema]", {
      workspaceId: data.workspaceId,
      connectionId: data.connection.id,
      schema,
    });
    // eslint-disable-next-line svelte/no-navigation-without-resolve -- pathOf localises it
    void goto(view ? `${path}?view=${encodeURIComponent(view)}` : path);
  }
</script>

<PageHeader title={m.schemas_title()} lead={m.schemas_lead()}>
  {#snippet actions()}
    {#if data.schemas.ok}
      <SchemaSelect
        schemas={data.schemas.data.schemas}
        value={data.schema}
        onchoose={choose}
        requireIdentifier={false}
        class="w-56"
      />
    {/if}
  {/snippet}
</PageHeader>

<SchemaTabs workspaceId={data.workspaceId} connectionId={data.connection.id} schema={data.schema} />

{@render children()}
