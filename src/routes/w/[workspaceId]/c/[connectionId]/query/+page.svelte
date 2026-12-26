<script lang="ts">
  import { browserClient, workspace } from "#lib/api/index.ts";
  import PageHeader from "#lib/components/page/PageHeader.svelte";
  import { can, connectionAccess } from "#lib/domain/access/can.ts";
  import { useConnection } from "#lib/features/connections/overview/queries.svelte.ts";
  import { pathOf } from "#lib/features/shell/routes.ts";
  import SqlWorkbench from "#lib/features/sql-editor/SqlWorkbench.svelte";
  import { m } from "#paraglide/messages.js";
  import type { PageProps } from "./$types";

  let { data }: PageProps = $props();

  const scope = $derived(workspace(data.workspaceId));
  const live = useConnection(() => ({
    workspaceId: data.workspaceId,
    connection: data.connection,
    loadedAt: data.connectionLoadedAt,
  }));

  const canSave = $derived(
    can("queries.save", {
      role: data.role,
      guest: data.access === "guest",
      impersonating: data.impersonating,
      connection: connectionAccess(live.current),
    }).allowed
  );

  const canWriteDdl = $derived(
    can("query.write", {
      role: data.role,
      guest: data.access === "guest",
      impersonating: data.impersonating,
      connection: connectionAccess(live.current),
    }).allowed
  );
  const canClearHistory = $derived(
    can("queries.save", {
      role: data.role,
      guest: data.access === "guest",
      impersonating: data.impersonating,
      connection: connectionAccess(live.current),
    }).allowed
  );

  // Read `schema_cache_ready` strictly from GET /connections/{id} (never mutation responses, Q98).
  const schemaCacheReady = $derived(live.current.schema_cache_ready ?? false);
</script>

<PageHeader title={m.query_title()} compact />
<section class="flex min-h-0 flex-1 flex-col gap-3" aria-label={m.query_title()}>
  {#key data.connection.id}
    <SqlWorkbench
      client={browserClient(scope)}
      {scope}
      workspaceId={data.workspaceId}
      connectionId={data.connection.id}
      defaultSchema={data.defaultSchema}
      baseSchemaEpoch={data.baseSchemaEpoch}
      {schemaCacheReady}
      initialLimit={data.queryLimit}
      initialHistory={data.history}
      initialHistoryError={data.historyFailed ? m.history_load_failed() : null}
      initialSaved={data.saved}
      initialSavedError={data.savedFailed ? m.saved_load_failed() : null}
      {canSave}
      canDeleteSaved={canSave}
      {canClearHistory}
      {canWriteDdl}
      migrationHref={(migrationId) =>
        pathOf("/w/[workspaceId]/c/[connectionId]/migrations/[migrationId]", {
          workspaceId: data.workspaceId,
          connectionId: data.connection.id,
          migrationId,
        })}
    />
  {/key}
</section>
