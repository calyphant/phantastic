<script lang="ts">
  import { onDestroy, untrack } from "svelte";
  import { goto } from "$app/navigation";
  import { ACCOUNT, browserClient, workspace } from "#lib/api/index.ts";
  import { can, connectionAccess } from "#lib/domain/access/can.ts";
  import AiPanel from "#lib/features/ai/AiPanel.svelte";
  import { useAiState } from "#lib/features/ai/state.svelte.ts";
  import { createHeartbeat } from "#lib/features/connections/heartbeat.svelte.ts";
  import { useConnection } from "#lib/features/connections/overview/queries.svelte.ts";
  import { usePanelHost } from "#lib/features/shell/panel.svelte.ts";
  import { pathOf } from "#lib/features/shell/routes.ts";
  import { QueryDraftStore } from "#lib/features/sql-editor/drafts.svelte.ts";
  import { m } from "#paraglide/messages.js";
  import { getLocale } from "#paraglide/runtime.js";
  import type { LayoutProps } from "./$types";

  // Every page of a connection keeps its database awake while the tab is open (task 8) and hosts
  // the shared SlidePanelHost AI assistant panel (Phase 7 D19). Keyed on both ids: moving to
  // another connection tears the old heartbeat down before the new one starts.

  let { data, params, children }: LayoutProps = $props();

  // `params` is a new object on every navigation, even between this connection's own pages; the
  // strings change only when the connection does, so the heartbeat is not restarted (and does not
  // beat again) on a move from the overview to settings.
  const workspaceId = $derived(params.workspaceId);
  const connectionId = $derived(params.connectionId);
  const panels = usePanelHost();
  const ai = useAiState();
  const scope = $derived(workspace(workspaceId));
  const quotaScope = $derived(data.access === "guest" ? scope : ACCOUNT);
  const locale = $derived(getLocale());

  const live = useConnection(() => ({
    workspaceId: data.workspaceId,
    connection: data.connection,
    loadedAt: data.connectionLoadedAt,
  }));

  const canRegisterAi = $derived(
    can("ai.register", {
      role: data.role,
      guest: data.access === "guest",
      impersonating: data.impersonating,
      connection: connectionAccess(live.current),
    }).allowed
  );

  $effect(() => {
    const heartbeat = createHeartbeat({ workspaceId, connectionId });
    return heartbeat.start();
  });

  // Register baseline connection context when a subpage has not set a richer one (D19, Q98).
  $effect(() => {
    if (!ai) return;
    const id = connectionId;
    const ready = live.current.schema_cache_ready ?? false;
    untrack(() => {
      if (!ai.pageContext || ai.pageContext.connectionId !== id) {
        ai.setContext({ connectionId: id, surface: "overview", schemaCacheReady: ready });
      }
    });
  });

  onDestroy(() => {
    if (ai?.pageContext?.connectionId === connectionId) ai.setContext(null);
    if (panels?.current?.id === "ai-assistant") panels.close();
  });

  let lastOpenNonce = 0;
  $effect(() => {
    if (!ai || !panels) return;
    const nonce = ai.openNonce;
    if (nonce === 0 || nonce === lastOpenNonce || !ai.available) return;
    lastOpenNonce = nonce;
    untrack(() => {
      panels.open({
        id: "ai-assistant",
        title: m.ai_panel_title(),
        size: "wide",
        content: aiPanelSnippet,
      });
    });
  });

  function openInQuery(sql: string) {
    if (ai?.pageContext?.connectionId === connectionId && ai.pageContext.onOpenInQuery) {
      ai.pageContext.onOpenInQuery(sql);
      return;
    }
    const drafts = new QueryDraftStore(workspaceId, connectionId, (n) =>
      m.query_tab_default({ n })
    );
    drafts.addTab(sql);
    const href = pathOf("/w/[workspaceId]/c/[connectionId]/query", { workspaceId, connectionId });
    // eslint-disable-next-line svelte/no-navigation-without-resolve -- pathOf localises it
    void goto(href);
  }
</script>

{#snippet aiPanelSnippet()}
  {#if ai}
    {#key connectionId}
      <AiPanel
        workspaceClient={browserClient(scope)}
        accountClient={browserClient(ACCOUNT)}
        {quotaScope}
        workspaceScope={scope}
        {connectionId}
        {ai}
        canRegister={canRegisterAi}
        {locale}
        migrationHref={(migrationId) =>
          pathOf("/w/[workspaceId]/c/[connectionId]/migrations/[migrationId]", {
            workspaceId,
            connectionId,
            migrationId,
          })}
        onOpenInQuery={openInQuery}
      />
    {/key}
  {/if}
{/snippet}

{@render children()}
