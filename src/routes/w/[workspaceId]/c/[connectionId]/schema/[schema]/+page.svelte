<script lang="ts">
  import { untrack } from "svelte";
  import { goto, invalidateAll } from "$app/navigation";
  import { page } from "$app/state";
  import { SvelteURLSearchParams } from "svelte/reactivity";
  import { toApiError } from "#lib/api/index.ts";
  import ErrorState from "#lib/components/states/ErrorState.svelte";
  import BotIcon from "@lucide/svelte/icons/bot";
  import DownloadIcon from "@lucide/svelte/icons/download";
  import { Button, buttonVariants } from "#lib/components/ui/button/index.ts";
  import { can } from "#lib/domain/access/can.ts";
  import { isIdentifier } from "#lib/domain/tables/identifier.ts";
  import { useAiState } from "#lib/features/ai/state.svelte.ts";
  import { pathOf } from "#lib/features/shell/routes.ts";
  import { m } from "#paraglide/messages.js";
  import { useConnection } from "#lib/features/connections/overview/queries.svelte.ts";
  import { presentError } from "#lib/features/errors/present.ts";
  import NewTableButton from "#lib/features/schema/create-table/NewTableButton.svelte";
  import BranchSwitcher from "#lib/features/migrations/branches/BranchSwitcher.svelte";
  import SchemaList from "#lib/features/schema/list/SchemaList.svelte";
  import AsleepBanner from "#lib/features/tables/AsleepBanner.svelte";
  import GuestPrintGuard from "#lib/features/tables/GuestPrintGuard.svelte";
  import type { PageProps } from "./$types";

  // One schema's list (Phase 5 task 20). The view is in `?view=` (D5). Export as SQL (task 38)
  // is a plain navigation to the streaming route: the file arrives as an attachment and the page
  // stays, and a refused export comes back here with a notice. The route takes identifier names
  // only, as the export does.

  let { data }: PageProps = $props();
  const live = useConnection(() => ({
    workspaceId: data.workspaceId,
    connection: data.connection,
    loadedAt: data.connectionLoadedAt,
  }));

  const asleep = $derived(
    (!data.schemas.ok && data.schemas.status === 503) ||
      (!data.tables.ok && data.tables.status === 503)
  );
  const exportHref = $derived(
    isIdentifier(data.schema)
      ? `${pathOf("/w/[workspaceId]/c/[connectionId]/schema/[schema]", {
          workspaceId: data.workspaceId,
          connectionId: data.connection.id,
          schema: data.schema,
        })}/export.sql`
      : null
  );
  const canPing = $derived(
    can("connections.ping", { role: data.role, guest: data.access === "guest" }).allowed
  );
  const failure = $derived(
    !asleep && !data.schemas.ok
      ? presentError(
          toApiError(null, new Response(null, { status: data.schemas.status })),
          {},
          {
            operation: "read",
          }
        )
      : null
  );

  const ai = useAiState();
  $effect(() => {
    if (!ai) return;
    const connectionId = data.connection.id;
    const schema = data.schema;
    const ready = live.current.schema_cache_ready ?? false;
    untrack(() => {
      ai.setContext({
        connectionId,
        surface: "schema",
        schemaCacheReady: ready,
        context: { schema_snapshot: { schema } },
      });
    });
  });

  // Picking a branch here views that branch's projected schema (`?series=`, Phase 6 task 62);
  // activating it is the switcher's own Make active action, not the pick.
  function selectSeries(seriesId: string) {
    const params = new SvelteURLSearchParams(page.url.search);
    params.set("series", seriesId);
    // eslint-disable-next-line svelte/no-navigation-without-resolve -- the same path, with its query
    void goto(`${page.url.pathname}?${params.toString()}`, {
      replace: true,
      shallow: true,
      state: page.state,
    });
  }
</script>

{#if asleep}
  <AsleepBanner
    workspaceId={data.workspaceId}
    connectionId={data.connection.id}
    {canPing}
    onwoke={() => void invalidateAll()}
  />
{:else if failure}
  <ErrorState error={failure} onRetry={() => void invalidateAll()} />
{:else}
  <GuestPrintGuard guest={data.access === "guest"}>
    {#key `${data.connection.id}:${data.schema}`}
      <div class="mb-2 flex flex-wrap justify-end gap-2">
        <BranchSwitcher
          workspaceId={data.workspaceId}
          connectionId={data.connection.id}
          role={data.role}
          policy={data.policy.ok ? data.policy.data.effective_policy : undefined}
          onActivated={() => void invalidateAll()}
          onSelect={selectSeries}
        />
        {#if ai?.available}
          <Button
            size="sm"
            variant="outline"
            onclick={() => ai.requestOpen({ tab: "ask", task: "schema_assist" })}
            data-testid="ai-ask-schema"
          >
            <BotIcon aria-hidden="true" />{m.ai_ask_schema()}
          </Button>
        {/if}
        {#if exportHref}
          <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- pathOf localises it -->
          <a
            href={exportHref}
            data-sveltekit-reload
            class={buttonVariants({ variant: "outline", size: "sm" })}
            data-testid="export-schema-sql"
          >
            <DownloadIcon aria-hidden="true" />{m.schemas_export_sql()}
          </a>
        {/if}
        <NewTableButton
          workspaceId={data.workspaceId}
          connection={live.current}
          role={data.role}
          guest={data.access === "guest"}
          impersonating={data.impersonating}
          schema={data.schema}
        />
      </div>
      <SchemaList
        workspaceId={data.workspaceId}
        connectionId={data.connection.id}
        schema={data.schema}
        seed={data.tables.ok ? { data: data.tables.data, loadedAt: data.tablesLoadedAt } : null}
      />
    {/key}
  </GuestPrintGuard>
{/if}
