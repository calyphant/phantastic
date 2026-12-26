<script lang="ts">
  import BotIcon from "@lucide/svelte/icons/bot";
  import HistoryIcon from "@lucide/svelte/icons/history";
  import PlayIcon from "@lucide/svelte/icons/play";
  import PlusIcon from "@lucide/svelte/icons/plus";
  import SaveIcon from "@lucide/svelte/icons/save";
  import SquareIcon from "@lucide/svelte/icons/square";
  import XIcon from "@lucide/svelte/icons/x";
  import type { SQLNamespace } from "@codemirror/lang-sql";
  import { createQuery, useQueryClient } from "@tanstack/svelte-query";
  import { onDestroy, onMount, untrack } from "svelte";
  import { SvelteSet } from "svelte/reactivity";
  import { goto } from "$app/navigation";
  import { page } from "$app/state";
  import {
    clearQueryHistory,
    deleteSavedQuery,
    getQueryHistory,
    getSchemaEpochs,
    isApiError,
    listSavedQueries,
    saveQuery,
    type ApplyMode,
    type Client,
    type QueryHistoryItem,
    type SaveQueryRequest,
    type SavedQueryItem,
  } from "#lib/api/index.ts";
  import SqlEditor from "#lib/components/code/SqlEditor.svelte";
  import ConfirmDialog from "#lib/components/confirm/ConfirmDialog.svelte";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { Checkbox } from "#lib/components/ui/checkbox/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import { Label } from "#lib/components/ui/label/index.ts";
  import * as Sheet from "#lib/components/ui/sheet/index.ts";
  import { Textarea } from "#lib/components/ui/textarea/index.ts";
  import { useAiState } from "#lib/features/ai/state.svelte.ts";
  import ConfirmTokenDialog from "#lib/features/confirm/ConfirmTokenDialog.svelte";
  import { migrationsKeys } from "#lib/features/migrations/keys.ts";
  import { schemaKeys } from "#lib/features/schema/keys.ts";
  import SchemaChangeOutcome from "#lib/features/schema-change/SchemaChangeOutcome.svelte";
  import { tablesKeys } from "#lib/features/tables/keys.ts";
  import type { Scope } from "#lib/api/index.ts";
  import { m } from "#paraglide/messages.js";
  import BatchResults from "./BatchResults.svelte";
  import ChartTab from "./ChartTab.svelte";
  import { sqlEditorKeys } from "./keys.ts";
  import { QueryDraftStore } from "./drafts.svelte.ts";
  import { QueryExplainController } from "./explain.svelte.ts";
  import HistoryPanel from "./HistoryPanel.svelte";
  import PlanTree from "./PlanTree.svelte";
  import QueryErrorView from "./QueryErrorView.svelte";
  import RefusalNotice from "./RefusalNotice.svelte";
  import ResultsGrid from "./ResultsGrid.svelte";
  import {
    DEFAULT_QUERY_LIMIT,
    MAX_QUERY_LIMIT,
    MIN_QUERY_LIMIT,
    QueryRunController,
    clampQueryLimit,
  } from "./run.svelte.ts";
  import SavedQueriesPanel from "./SavedQueriesPanel.svelte";
  import SaveQueryDialog from "./SaveQueryDialog.svelte";
  import { loadSqlCompletion } from "./schema-completion.svelte.ts";
  import { QueryStreamController } from "./stream.svelte.ts";

  // Main SQL workbench for `/w/[workspaceId]/c/[connectionId]/query` (Phase 7 7.1–7.5).
  // Drafts live in sessionStorage (SQL + title only, D16). Run stays enabled for reads even after
  // 403/503 write refusals (D2, D8). All SSE streams abort cleanly on destroy and `pagehide` (D3).
  let {
    client,
    scope,
    workspaceId,
    connectionId,
    defaultSchema = "public",
    baseSchemaEpoch = null,
    schemaCacheReady = true,
    initialLimit = DEFAULT_QUERY_LIMIT,
    initialHistory = [],
    initialHistoryError = null,
    initialSaved = [],
    initialSavedError = null,
    canSave = true,
    canDeleteSaved = true,
    canClearHistory = true,
    canWriteDdl = true,
    locale = "en-US",
    zone = undefined,
    migrationHref,
  }: {
    client: Client;
    scope: Scope;
    workspaceId: string;
    connectionId: string;
    defaultSchema?: string;
    baseSchemaEpoch?: number | null;
    schemaCacheReady?: boolean;
    initialLimit?: number;
    initialHistory?: readonly QueryHistoryItem[];
    initialHistoryError?: string | null;
    initialSaved?: readonly SavedQueryItem[];
    initialSavedError?: string | null;
    canSave?: boolean;
    canDeleteSaved?: boolean;
    canClearHistory?: boolean;
    canWriteDdl?: boolean;
    locale?: string;
    zone?: string | undefined;
    migrationHref?: (id: string) => string;
  } = $props();

  const queryClient = useQueryClient();
  const ai = useAiState();
  const drafts = untrack(
    () => new QueryDraftStore(workspaceId, connectionId, (n) => m.query_tab_default({ n }))
  );
  const runner = new QueryRunController(
    () => client,
    () => connectionId
  );
  const streamer = new QueryStreamController(
    () => client,
    () => connectionId
  );
  const explainer = new QueryExplainController(
    () => client,
    () => connectionId
  );

  // Live schema epoch synced via `schemaKeys.epochs` so DDL stays protected after invalidation.
  const epochsQuery = createQuery(() => ({
    queryKey: schemaKeys.epochs(scope, connectionId, defaultSchema),
    queryFn: ({ signal }: { signal: AbortSignal }) =>
      getSchemaEpochs(client, connectionId, defaultSchema, signal),
    initialData: baseSchemaEpoch !== null ? { schema_epoch: baseSchemaEpoch } : undefined,
  }));
  const liveEpoch = $derived(epochsQuery.data?.schema_epoch ?? baseSchemaEpoch);

  const savedQuery = createQuery(() => ({
    queryKey: sqlEditorKeys.saved(scope, connectionId),
    queryFn: async ({ signal }: { signal: AbortSignal }) =>
      (await listSavedQueries(client, connectionId, signal)).saved,
    initialData: initialSavedError ? undefined : [...initialSaved],
  }));

  const historyQuery = createQuery(() => ({
    queryKey: sqlEditorKeys.history(scope, connectionId),
    queryFn: async ({ signal }: { signal: AbortSignal }) =>
      (await getQueryHistory(client, connectionId, { limit: 50, offset: 0 }, signal)).history,
    initialData: initialHistoryError ? undefined : [...initialHistory],
  }));

  let requestedLimit = $state(untrack(() => clampQueryLimit(initialLimit)));
  let applyMode = $state<ApplyMode>("now");
  let downSql = $state("");
  let analyze = $state(false);
  let buffers = $state(false);
  let resultTab = $state<"results" | "plan" | "chart">("results");
  let activeOutput = $state<"run" | "stream">("run");

  // Read `?rail` from `$app/state` `page.url` so SSR and client hydration always agree (C19).
  let railTab = $state<"saved" | "history">(
    untrack(() => (page.url.searchParams.get("rail") === "history" ? "history" : "saved"))
  );
  let mobileRailOpen = $state(false);
  let saveDialogOpen = $state(false);
  const tabGroupId = $props.id();
  const railTabGroupId = `${tabGroupId}-rail`;
  const resultTabGroupId = `${tabGroupId}-result`;

  function setRailTab(next: "saved" | "history") {
    railTab = next;
    if (typeof window === "undefined") return;
    const url = new URL(page.url.href);
    url.searchParams.set("rail", next);
    // eslint-disable-next-line svelte/no-navigation-without-resolve -- stays on current route
    void goto(url.pathname + url.search + url.hash, { replace: true, reset: false });
  }

  let replacePending = $state<{ sql: string; title?: string } | null>(null);
  let replaceDialogOpen = $state(false);

  let sqlSchema = $state<SQLNamespace | undefined>(undefined);
  let extraHistory = $state<QueryHistoryItem[]>([]);
  let historyHasMore = $state(untrack(() => initialHistory.length >= 50));
  let historyLoadingMore = $state(false);
  let historyActionError = $state<string | null>(null);
  let savedActionError = $state<string | null>(null);

  const historyItems = $derived.by(() => {
    const base = historyQuery.data ?? [];
    if (extraHistory.length === 0) return base;
    const seen = new SvelteSet(base.map((item) => item.id));
    const out = [...base];
    for (const item of extraHistory) {
      if (!seen.has(item.id)) {
        seen.add(item.id);
        out.push(item);
      }
    }
    return out;
  });
  const historyError = $derived(
    historyActionError ??
      (historyQuery.error instanceof Error ? historyQuery.error.message : initialHistoryError)
  );
  const savedItems = $derived(savedQuery.data ?? []);
  const savedError = $derived(
    savedActionError ??
      (savedQuery.error instanceof Error ? savedQuery.error.message : initialSavedError)
  );

  let runConfirmDialog = $state<ReturnType<typeof ConfirmTokenDialog>>();
  let explainConfirmDialog = $state<ReturnType<typeof ConfirmTokenDialog>>();

  const activeSql = $derived(drafts.activeTab?.sql ?? "");
  const activeRun = $derived(runner.state);
  const activeExplain = $derived(explainer.state);

  const runInputKey = $derived.by(() => {
    if (activeRun.kind === "needs_confirmation" && activeRun.challenge.governedBy !== "query") {
      return `${activeSql}\0${applyMode}\0${liveEpoch}\0${downSql}`;
    }
    return activeSql;
  });

  const runTypedExpected = $derived.by(() => {
    if (activeRun.kind !== "needs_confirmation") return undefined;
    const lvl = activeRun.challenge.riskLevel;
    return lvl === "destructive" || lvl === "security_sensitive" ? "CONFIRM" : undefined;
  });

  const explainTypedExpected = $derived.by(() => {
    if (activeExplain.kind !== "needs_confirmation") return undefined;
    const lvl = activeExplain.challenge.riskLevel;
    return lvl === "destructive" || lvl === "security_sensitive" ? "CONFIRM" : undefined;
  });

  // Invalidate schema/tables/migrations caches after DDL returns from /query/execute (D6).
  $effect(() => {
    if (activeRun.kind !== "migration") return;
    const status = activeRun.migration.status;
    untrack(() => {
      void queryClient.invalidateQueries({
        queryKey: migrationsKeys.connection(scope, connectionId),
      });
      if (status === "applied") {
        // Invalidate every schema read for this connection in case DDL touched a non-default schema.
        void queryClient.invalidateQueries({
          queryKey: schemaKeys.ofConnection(scope, connectionId),
        });
        void queryClient.invalidateQueries({
          queryKey: tablesKeys.schemas(scope, connectionId),
        });
        void queryClient.invalidateQueries({
          queryKey: tablesKeys.list(scope, connectionId, defaultSchema),
        });
      }
    });
  });

  // Register governed context for the shared AI panel (D19, Q98), clearing on unmount so customer
  // SQL/rows and unmounted closures never leak across pages.
  $effect(() => {
    if (!ai) return;
    const sql = activeSql;
    const runState = activeRun;
    const ready = schemaCacheReady;
    const epoch = liveEpoch;
    untrack(() => {
      ai.setContext({
        connectionId,
        surface:
          runState.kind === "error" ? "error" : runState.kind === "rows" ? "results" : "query",
        sql,
        schemaCacheReady: ready,
        baseSchemaEpoch: epoch,
        context:
          runState.kind === "error"
            ? { sql, error_payload: { error: runState.error, error_code: runState.errorCode } }
            : runState.kind === "rows"
              ? {
                  sql,
                  runtime_metrics: {
                    row_count: runState.rowCount,
                    duration_ms: runState.durationMs,
                  },
                  sample_rows: runState.rows.slice(0, 20) as Record<string, never>[],
                }
              : { sql },
        onInsertSql: (snippet) => {
          const next = activeSql.trim() ? `${activeSql}\n\n${snippet}` : snippet;
          drafts.updateSql(next);
        },
        onReplaceSql: (nextSql) => drafts.updateSql(nextSql),
        onOpenInQuery: (nextSql) => drafts.addTab(nextSql),
        onOpenExplain: () => {
          resultTab = "plan";
          void runExplain(false);
        },
      });
    });
  });

  onMount(() => {
    const ac = new AbortController();
    void loadSqlCompletion(client, connectionId, defaultSchema, ac.signal).then((ns) => {
      if (!ac.signal.aborted) sqlSchema = ns;
    });
    const mq = window.matchMedia("(min-width: 1024px)");
    const onBreakpoint = (e: MediaQueryListEvent) => {
      if (e.matches) mobileRailOpen = false;
    };
    mq.addEventListener("change", onBreakpoint);
    const onPageHide = () => {
      runner.abort();
      streamer.dispose();
      explainer.abort();
    };
    window.addEventListener("pagehide", onPageHide);
    return () => {
      ac.abort();
      mq.removeEventListener("change", onBreakpoint);
      window.removeEventListener("pagehide", onPageHide);
    };
  });

  onDestroy(() => {
    runner.abort();
    streamer.dispose();
    explainer.abort();
    if (ai?.pageContext?.connectionId === connectionId && ai.pageContext.onOpenInQuery) {
      ai.setContext(null);
    }
  });

  async function runQuery(sqlOverride?: string) {
    const sql = (sqlOverride ?? activeSql).trim();
    if (!sql || streamer.active) return;
    streamer.reset();
    activeOutput = "run";
    resultTab = "results";
    const next = await runner.run({
      sql,
      requestedLimit,
      applyMode,
      baseSchemaEpoch: liveEpoch,
      downSql: downSql.trim() || null,
    });
    if (next.kind === "needs_confirmation") {
      runConfirmDialog?.ask(next.challenge, { reopened: next.reopened });
    }
  }

  async function runStream() {
    const sql = activeSql.trim();
    if (!sql || runner.busy) return;
    activeOutput = "stream";
    resultTab = "results";
    await streamer.start(sql);
  }

  async function runExplain(useAnalyze: boolean) {
    const sql = activeSql.trim();
    if (!sql) return;
    resultTab = "plan";
    const next = await explainer.explain({
      sql,
      analyze: useAnalyze,
      buffers: useAnalyze && buffers,
    });
    if (next.kind === "needs_confirmation") {
      explainConfirmDialog?.ask(next.challenge, { reopened: next.reopened });
    }
  }

  function requestLoadSql(sql: string, title?: string) {
    if (activeSql.trim() && activeSql.trim() !== sql.trim()) {
      replacePending = { sql, title };
      replaceDialogOpen = true;
      return;
    }
    drafts.replaceOrOpen(sql, { mode: "replace", title });
  }

  async function loadMoreHistory() {
    if (historyLoadingMore || !historyHasMore) return;
    historyLoadingMore = true;
    historyActionError = null;
    try {
      const res = await getQueryHistory(client, connectionId, {
        limit: 50,
        offset: historyItems.length,
      });
      const existing = new Set(historyItems.map((item) => item.id));
      const fresh = res.history.filter((item) => !existing.has(item.id));
      extraHistory = [...extraHistory, ...fresh];
      historyHasMore = res.history.length >= 50;
    } catch (err) {
      historyActionError = err instanceof Error ? err.message : m.history_load_failed();
    } finally {
      historyLoadingMore = false;
    }
  }

  async function handleClearHistory(signal: AbortSignal) {
    await clearQueryHistory(client, connectionId, signal);
    extraHistory = [];
    historyHasMore = false;
    historyActionError = null;
    queryClient.setQueryData<QueryHistoryItem[]>(sqlEditorKeys.history(scope, connectionId), []);
    void queryClient.invalidateQueries({ queryKey: sqlEditorKeys.history(scope, connectionId) });
  }

  async function handleSaveQuery(body: SaveQueryRequest, signal: AbortSignal) {
    await saveQuery(client, connectionId, body, signal);
    savedActionError = null;
    try {
      await queryClient.invalidateQueries({ queryKey: sqlEditorKeys.saved(scope, connectionId) });
    } catch (err) {
      // The save itself already committed; surface refresh failure without re-opening Save.
      savedActionError = err instanceof Error ? err.message : m.saved_refresh_failed();
    }
  }

  async function handleDeleteSaved(id: string, signal: AbortSignal) {
    try {
      await deleteSavedQuery(client, connectionId, id, signal);
    } catch (err) {
      if (isApiError(err) && err.status === 404) {
        savedActionError = m.saved_not_found();
      } else {
        throw err;
      }
    }
    queryClient.setQueryData<SavedQueryItem[]>(sqlEditorKeys.saved(scope, connectionId), (list) =>
      list ? list.filter((item) => item.id !== id) : []
    );
    void queryClient.invalidateQueries({ queryKey: sqlEditorKeys.saved(scope, connectionId) });
  }
</script>

<div class="flex min-h-0 flex-1 flex-col gap-4 lg:flex-row" data-slot="sql-workbench">
  <div class="flex min-w-0 flex-1 flex-col gap-3">
    <!-- Tab bar -->
    <div class="flex items-center gap-1 overflow-x-auto border-b pb-1">
      <div class="flex items-center gap-1" role="tablist" aria-label={m.query_title()}>
        {#each drafts.tabs as tab (tab.id)}
          <button
            type="button"
            role="tab"
            aria-selected={tab.id === drafts.activeTabId}
            class="shrink-0 rounded-t-md border border-b-0 px-3 py-1.5 text-xs font-medium focus-visible:outline-2 focus-visible:outline-ring {tab.id ===
            drafts.activeTabId
              ? 'bg-background'
              : 'bg-muted/40'}"
            onclick={() => drafts.selectTab(tab.id)}
          >
            {tab.title}
          </button>
        {/each}
      </div>
      {#if drafts.activeTab}
        <Button
          variant="ghost"
          size="icon"
          class="size-7 shrink-0 text-muted-foreground hover:text-foreground"
          aria-label={m.query_close_tab({ title: drafts.activeTab.title })}
          onclick={() => drafts.closeTab(drafts.activeTabId)}
        >
          <XIcon class="size-3" aria-hidden="true" />
        </Button>
      {/if}
      <Button
        variant="ghost"
        size="icon"
        class="size-7 shrink-0"
        aria-label={m.query_new_tab()}
        onclick={() => drafts.addTab()}
      >
        <PlusIcon class="size-3.5" aria-hidden="true" />
      </Button>
    </div>

    <!-- Toolbar -->
    <div class="flex flex-wrap items-center gap-2">
      <Button
        size="sm"
        disabled={!activeSql.trim() || runner.busy || streamer.active}
        onclick={() => void runQuery()}
      >
        <PlayIcon class="size-3.5" aria-hidden="true" />
        {runner.busy ? m.query_running() : m.query_run()}
      </Button>
      {#if streamer.active}
        <Button
          size="sm"
          variant="destructive"
          disabled={streamer.status === "cancelling"}
          onclick={() => void streamer.cancel()}
        >
          <SquareIcon class="size-3.5" aria-hidden="true" />
          {streamer.status === "cancelling" ? m.query_cancelling() : m.query_cancel()}
        </Button>
      {:else}
        <Button
          size="sm"
          variant="outline"
          disabled={!activeSql.trim() || streamer.rateLimited || runner.busy}
          onclick={() => void runStream()}
        >
          {streamer.rateLimited
            ? m.query_rate_limited({ seconds: streamer.retryAfterSeconds })
            : m.query_run_all()}
        </Button>
      {/if}
      <Button
        size="sm"
        variant="outline"
        disabled={!activeSql.trim() || explainer.busy}
        onclick={() => void runExplain(analyze)}
      >
        {analyze ? m.query_explain_analyze() : m.query_explain()}
      </Button>
      <label class="flex items-center gap-1.5 text-xs">
        <Checkbox bind:checked={analyze} />
        <span>{m.query_explain_include_analyze()}</span>
      </label>
      <label class="flex items-center gap-1.5 text-xs {analyze ? '' : 'text-muted-foreground'}">
        <Checkbox bind:checked={buffers} disabled={!analyze} />
        <span>{m.query_explain_buffers()}</span>
      </label>
      {#if canSave}
        <Button
          size="sm"
          variant="outline"
          disabled={!activeSql.trim()}
          onclick={() => (saveDialogOpen = true)}
        >
          <SaveIcon class="size-3.5" aria-hidden="true" />
          {m.query_save()}
        </Button>
      {/if}
      {#if ai?.available}
        <Button
          size="sm"
          variant="outline"
          disabled={!activeSql.trim()}
          onclick={() => ai.requestOpen({ tab: "ask", task: "explain" })}
        >
          <BotIcon class="size-3.5" aria-hidden="true" />
          {m.query_explain_ai()}
        </Button>
      {/if}
      <div class="ml-auto flex items-center gap-2 text-xs">
        <Label for="query-limit-input">{m.query_limit_label()}</Label>
        <Input
          id="query-limit-input"
          type="number"
          min={MIN_QUERY_LIMIT}
          max={MAX_QUERY_LIMIT}
          class="h-8 w-24 font-mono"
          value={requestedLimit}
          onchange={(e) => {
            const next = clampQueryLimit(Number((e.currentTarget as HTMLInputElement).value));
            requestedLimit = next;
            (e.currentTarget as HTMLInputElement).value = String(next);
          }}
        />
        <Button size="sm" variant="ghost" class="lg:hidden" onclick={() => (mobileRailOpen = true)}>
          <HistoryIcon class="size-3.5" aria-hidden="true" />
          {railTab === "saved" ? m.query_saved_tab() : m.query_history_tab()}
        </Button>
      </div>
    </div>

    <!-- SQL Editor -->
    <SqlEditor
      bind:value={() => activeSql, (next) => drafts.updateSql(next)}
      label={m.query_title()}
      schema={sqlSchema}
      placeholder={m.query_editor_placeholder()}
      onSubmit={(next) => {
        drafts.updateSql(next);
        void runQuery(next);
      }}
    />

    <!-- Optional DDL disclosure (never sniffs SQL client-side, D6) -->
    {#if canWriteDdl}
      <details class="rounded-md border px-3 py-2 text-xs">
        <summary class="cursor-pointer font-medium">{m.query_ddl_options()}</summary>
        <div class="mt-2 grid gap-3 sm:grid-cols-2">
          <div class="grid gap-1">
            <Label for="query-apply-mode">{m.query_apply_mode()}</Label>
            <select
              id="query-apply-mode"
              class="h-8 rounded-md border bg-background px-2 text-xs"
              bind:value={applyMode}
            >
              <option value="now">{m.schema_change_mode_now()}</option>
              <option value="pending">{m.schema_change_mode_pending()}</option>
              <option value="background">{m.schema_change_mode_background()}</option>
              <option value="review_required">{m.schema_change_mode_review()}</option>
            </select>
          </div>
          <div class="grid gap-1">
            <Label for="query-down-sql">{m.query_rollback_sql()}</Label>
            <Textarea
              id="query-down-sql"
              rows={2}
              class="font-mono text-xs"
              placeholder={m.query_rollback_sql_placeholder()}
              bind:value={downSql}
            />
          </div>
        </div>
      </details>
    {/if}

    <!-- Results / Plan / Chart tabs -->
    <div
      class="flex gap-1.5 border-b pb-1"
      role="tablist"
      tabindex="-1"
      aria-label={m.query_results_tab()}
      onkeydown={(e) => {
        const order = ["results", "plan", "chart"] as const;
        const idx = order.indexOf(resultTab);
        let next: (typeof order)[number] | null = null;
        if (e.key === "ArrowRight") next = order[(idx + 1) % order.length];
        else if (e.key === "ArrowLeft") next = order[(idx - 1 + order.length) % order.length];
        else if (e.key === "Home") next = order[0];
        else if (e.key === "End") next = order[order.length - 1];
        if (!next) return;
        e.preventDefault();
        resultTab = next;
        document.getElementById(`${resultTabGroupId}-${next}`)?.focus();
      }}
    >
      <Button
        id="{resultTabGroupId}-results"
        role="tab"
        tabindex={resultTab === "results" ? 0 : -1}
        size="sm"
        variant={resultTab === "results" ? "default" : "ghost"}
        aria-selected={resultTab === "results"}
        aria-controls="{resultTabGroupId}-panel"
        onclick={() => (resultTab = "results")}
      >
        {m.query_results_tab()}
      </Button>
      <Button
        id="{resultTabGroupId}-plan"
        role="tab"
        tabindex={resultTab === "plan" ? 0 : -1}
        size="sm"
        variant={resultTab === "plan" ? "default" : "ghost"}
        aria-selected={resultTab === "plan"}
        aria-controls="{resultTabGroupId}-panel"
        onclick={() => (resultTab = "plan")}
      >
        {m.query_plan_tab()}
      </Button>
      <Button
        id="{resultTabGroupId}-chart"
        role="tab"
        tabindex={resultTab === "chart" ? 0 : -1}
        size="sm"
        variant={resultTab === "chart" ? "default" : "ghost"}
        aria-selected={resultTab === "chart"}
        aria-controls="{resultTabGroupId}-panel"
        onclick={() => (resultTab = "chart")}
      >
        {m.query_chart_tab()}
      </Button>
    </div>

    <div
      id="{resultTabGroupId}-panel"
      role="tabpanel"
      aria-labelledby="{resultTabGroupId}-{resultTab}"
      class="flex min-h-0 flex-1 flex-col gap-2"
    >
      {#if resultTab === "results"}
        {#if activeOutput === "stream"}
          {#if streamer.status === "refused" && streamer.refusalCode}
            <RefusalNotice
              code={streamer.refusalCode}
              message={streamer.message ?? streamer.refusalCode}
              onRunInstead={() => void runQuery()}
            />
          {:else if streamer.status === "rate_limited"}
            <QueryErrorView
              kind="rate_limited"
              message={streamer.message ?? m.query_rate_limited_title()}
              retryAfter={streamer.retryAfterSeconds || null}
              onRetry={streamer.rateLimited ? undefined : () => void runStream()}
            />
          {:else if streamer.status === "error"}
            <QueryErrorView
              kind="error"
              message={streamer.message ?? m.query_title()}
              onRetry={() => void runStream()}
            />
          {:else if streamer.status !== "idle"}
            {#if streamer.status === "torn"}
              <p class="text-xs text-muted-foreground" role="status">{m.query_stream_torn()}</p>
            {/if}
            {#if streamer.message}
              <p class="text-xs text-muted-foreground" role="status">{streamer.message}</p>
            {/if}
            <ResultsGrid
              columns={streamer.columns}
              rows={streamer.rows}
              rowCount={streamer.rowCount}
              clientTruncated={streamer.truncatedByClient}
              streaming={streamer.active}
              {locale}
              {zone}
            />
          {:else}
            <p
              class="rounded-md border border-dashed p-6 text-center text-sm text-muted-foreground"
            >
              {m.query_empty_results()}
            </p>
          {/if}
        {:else if activeRun.kind === "idle"}
          <p class="rounded-md border border-dashed p-6 text-center text-sm text-muted-foreground">
            {m.query_empty_results()}
          </p>
        {:else if activeRun.kind === "running"}
          <p class="text-sm text-muted-foreground" role="status">{m.query_running()}</p>
        {:else if activeRun.kind === "rows"}
          <ResultsGrid
            columns={activeRun.columns}
            rows={activeRun.rows}
            rowCount={activeRun.rowCount}
            durationMs={activeRun.durationMs}
            truncated={activeRun.truncated}
            {locale}
            {zone}
            onRunAll={() => void runStream()}
          />
        {:else if activeRun.kind === "batch"}
          <BatchResults
            results={activeRun.results}
            transaction={activeRun.transaction}
            firstErrorIndex={activeRun.firstErrorIndex}
            {locale}
            {zone}
          />
        {:else if activeRun.kind === "migration"}
          <SchemaChangeOutcome result={activeRun.migration} {migrationHref} />
        {:else if activeRun.kind === "refused"}
          <RefusalNotice
            code={activeRun.code}
            message={activeRun.message}
            statementCount={activeRun.statementCount}
            statementIndex={activeRun.statementIndex}
          />
        {:else if activeRun.kind === "error"}
          <QueryErrorView
            kind="error"
            message={activeRun.error}
            errorCode={activeRun.errorCode}
            isTimeout={activeRun.isTimeout}
            onSuggestFix={ai?.available
              ? () => ai.requestOpen({ tab: "ask", task: "error_fix" })
              : undefined}
          />
        {:else if activeRun.kind === "unavailable"}
          <QueryErrorView
            kind="unavailable"
            message={activeRun.message}
            onRetry={() => void runQuery()}
          />
        {:else if activeRun.kind === "role_refused" || activeRun.kind === "access_refused"}
          <QueryErrorView
            kind={activeRun.kind}
            message={activeRun.message}
            onRetry={() => void runQuery()}
          />
        {:else if activeRun.kind === "lock_contention"}
          <QueryErrorView
            kind="lock_contention"
            message={activeRun.message}
            migrationId={activeRun.migrationId}
            {migrationHref}
          />
        {:else if activeRun.kind === "rate_limited"}
          <QueryErrorView
            kind="rate_limited"
            message={activeRun.message}
            retryAfter={activeRun.retryAfter}
            onRetry={() => void runQuery()}
          />
        {/if}
      {:else if resultTab === "plan"}
        {#if activeExplain.kind === "loading"}
          <p class="text-sm text-muted-foreground" role="status">{m.query_running()}</p>
        {:else if activeExplain.kind === "ready"}
          <PlanTree response={activeExplain.response} />
        {:else if activeExplain.kind === "refused"}
          <RefusalNotice
            code={activeExplain.code}
            message={activeExplain.message}
            onExplainPlain={() => void runExplain(false)}
          />
        {:else if activeExplain.kind === "error"}
          <QueryErrorView kind="error" message={activeExplain.message} />
        {:else if activeExplain.kind === "unavailable"}
          <QueryErrorView kind="unavailable" message={activeExplain.message} />
        {:else if activeExplain.kind === "lock_contention"}
          <QueryErrorView
            kind="lock_contention"
            message={activeExplain.message}
            migrationId={activeExplain.migrationId}
            {migrationHref}
          />
        {:else}
          <PlanTree response={null} />
        {/if}
      {:else if resultTab === "chart"}
        <ChartTab
          {client}
          {connectionId}
          sql={activeOutput === "stream"
            ? activeSql
            : activeRun.kind === "rows"
              ? activeRun.sql
              : activeSql}
          rows={activeOutput === "stream"
            ? streamer.rows
            : activeRun.kind === "rows"
              ? activeRun.rows
              : []}
        />
      {/if}
    </div>
  </div>

  {#snippet railContent()}
    <div
      class="flex gap-1.5 border-b pb-2"
      role="tablist"
      tabindex="-1"
      aria-label={railTab === "saved" ? m.query_saved_tab() : m.query_history_tab()}
      onkeydown={(e) => {
        let next: "saved" | "history" | null = null;
        if (e.key === "ArrowRight" || e.key === "ArrowLeft")
          next = railTab === "saved" ? "history" : "saved";
        else if (e.key === "Home") next = "saved";
        else if (e.key === "End") next = "history";
        if (!next) return;
        e.preventDefault();
        setRailTab(next);
        document.getElementById(`${railTabGroupId}-${next}`)?.focus();
      }}
    >
      <Button
        id="{railTabGroupId}-saved"
        role="tab"
        tabindex={railTab === "saved" ? 0 : -1}
        size="sm"
        variant={railTab === "saved" ? "default" : "ghost"}
        aria-selected={railTab === "saved"}
        aria-controls="{railTabGroupId}-panel"
        onclick={() => setRailTab("saved")}
      >
        {m.query_saved_tab()}
      </Button>
      <Button
        id="{railTabGroupId}-history"
        role="tab"
        tabindex={railTab === "history" ? 0 : -1}
        size="sm"
        variant={railTab === "history" ? "default" : "ghost"}
        aria-selected={railTab === "history"}
        aria-controls="{railTabGroupId}-panel"
        onclick={() => setRailTab("history")}
      >
        {m.query_history_tab()}
      </Button>
    </div>
    <div
      id="{railTabGroupId}-panel"
      role="tabpanel"
      aria-labelledby="{railTabGroupId}-{railTab}"
      class="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto"
    >
      {#if railTab === "saved"}
        <SavedQueriesPanel
          items={savedItems}
          loading={savedQuery.isFetching}
          error={savedError}
          canDelete={canDeleteSaved}
          onSelect={(sql, title) => {
            mobileRailOpen = false;
            requestLoadSql(sql, title);
          }}
          onDelete={handleDeleteSaved}
        />
      {:else}
        <HistoryPanel
          items={historyItems}
          loading={historyQuery.isFetching || historyLoadingMore}
          hasMore={historyHasMore}
          error={historyError}
          canClear={canClearHistory}
          {locale}
          {zone}
          onLoadMore={() => void loadMoreHistory()}
          onSelect={(sql) => {
            mobileRailOpen = false;
            requestLoadSql(sql);
          }}
          onClear={handleClearHistory}
        />
      {/if}
    </div>
  {/snippet}

  <!-- Desktop side rail -->
  <aside
    class="hidden w-72 shrink-0 flex-col gap-3 rounded-md border p-3 lg:flex"
    aria-label={railTab === "saved" ? m.query_saved_tab() : m.query_history_tab()}
  >
    {@render railContent()}
  </aside>

  <!-- Phone bottom sheet -->
  <Sheet.Root bind:open={mobileRailOpen}>
    <Sheet.Content
      side="bottom"
      class="flex max-h-[80vh] min-h-0 flex-col gap-3 overflow-y-auto p-4 lg:hidden"
    >
      <Sheet.Header class="p-0">
        <Sheet.Title
          >{railTab === "saved" ? m.query_saved_tab() : m.query_history_tab()}</Sheet.Title
        >
      </Sheet.Header>
      {@render railContent()}
    </Sheet.Content>
  </Sheet.Root>
</div>

<SaveQueryDialog bind:open={saveDialogOpen} sql={activeSql} onSave={handleSaveQuery} />

<ConfirmDialog
  bind:open={replaceDialogOpen}
  title={m.query_replace_unsaved_title()}
  target={drafts.activeTab?.title ?? ""}
  consequence={m.query_replace_unsaved_body()}
  confirmLabel={m.query_replace_confirm()}
  onConfirm={async () => {
    if (replacePending) {
      drafts.replaceOrOpen(replacePending.sql, { mode: "replace", title: replacePending.title });
      replacePending = null;
    }
  }}
/>

<ConfirmTokenDialog
  bind:this={runConfirmDialog}
  title={m.query_title()}
  target={connectionId}
  consequence={m.schema_change_confirm_consequence()}
  confirmLabel={m.query_run()}
  sql={activeRun.kind === "needs_confirmation" ? activeRun.sql : activeSql}
  expected={runTypedExpected}
  inputKey={runInputKey}
  onConfirm={async (token, signal) => {
    const next = await runner.confirm(token, signal);
    if (next.kind === "needs_confirmation") {
      runConfirmDialog?.ask(next.challenge, { reopened: true });
      throw new Error("confirmation asked again");
    }
  }}
/>

<ConfirmTokenDialog
  bind:this={explainConfirmDialog}
  title={m.query_explain_analyze()}
  target={connectionId}
  consequence={m.schema_change_confirm_consequence()}
  confirmLabel={m.query_explain_analyze()}
  sql={activeExplain.kind === "needs_confirmation" ? activeExplain.sql : activeSql}
  expected={explainTypedExpected}
  inputKey={`${activeSql}\0${analyze}\0${buffers}`}
  onConfirm={async (token, signal) => {
    const next = await explainer.confirm(token, signal);
    if (next.kind === "needs_confirmation") {
      explainConfirmDialog?.ask(next.challenge, { reopened: true });
      throw new Error("confirmation asked again");
    }
  }}
/>
