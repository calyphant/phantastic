<!-- src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/queries/+page.svelte -->
<script lang="ts">
  import { page } from "$app/stores";
  import { onMount, onDestroy } from "svelte";
  import { createCalyphantApi } from "$lib/api";
  import { readAccessToken } from "$lib/utils/auth-cookies";
  import { toast } from "$lib/stores/toast.svelte";
  import { workspaceScopedStatusMessage } from "$lib/utils/workspace-api-errors";
  import MarkdownRenderer from "$lib/components/ui/MarkdownRenderer.svelte";
  import AiQuotaModal from "$lib/components/ai/AiQuotaModal.svelte";
  import SqlEditor from "$lib/components/ui/SqlEditor.svelte";
  import Modal from "$lib/components/ui/Modal.svelte";
  import QueryChart, { type ChartSpec, type ChartType } from "$lib/components/charts/QueryChart.svelte";
  import MigrationSaveChangeModal from "$lib/components/migrations/MigrationSaveChangeModal.svelte";
  import {
    buildAiSqlSaveChangePayload,
    suggestLabelFromPrompt,
  } from "$lib/stores/migrations/ai-sql-save-change-payload";
  import type {
    MigrationSaveChangePayload,
    SaveChangeFetchers,
  } from "$lib/stores/migrations/save-change-state.svelte";
  import type { MigrationRecoveryKey } from "$lib/stores/migrations/failure-recovery";
  import type {
    QueryExecutionResult,
    SavedQuery,
    QueryHistoryItem,
    ConnectionResponse,
    ExplainSqlResponse,
    ExplainAiSqlResponse,
    AiQuotaResponse,
    ApiFailure,
    QueryColumnDescription,
  } from "$lib/api";

  // ── API + page context ────────────────────────────────────────────────────
  const api = createCalyphantApi({
    getAccessToken: () => readAccessToken(),
  });
  const conn = $derived($page.data?.connection as ConnectionResponse | undefined);
  const slug = $derived($page.data?.workspaceSlug as string | undefined);
  const connId = $derived($page.data?.connectionId as string);

  // ── Editor state ──────────────────────────────────────────────────────────
  let sql = $state("-- Write your SQL here.\n-- Ctrl+Enter to run.\n\nSELECT * FROM ");
  // Kept in sync by SqlEditor's onlint callback, which runs on every doc change.
  let lintHasError = $state(false);

  // ── Execution state ───────────────────────────────────────────────────────
  type RunMode = "execute" | "explain" | "stream";
  let runMode = $state<RunMode>("execute");
  function runButtonLabel(mode: RunMode): string {
    if (mode === "execute") return "Run";
    if (mode === "explain") return "Explain";
    return "Stream";
  }
  let running = $state(false);
  let streaming = $state(false);
  let currentPid = $state<number | null>(null);
  let result = $state<QueryExecutionResult | null>(null);
  let explainResult = $state<ExplainSqlResponse | null>(null);
  let explainAiResult = $state<ExplainAiSqlResponse | null>(null);
  let streamRows = $state<Record<string, unknown>[]>([]);
  let streamColumns = $state<string[]>([]);
  let streamDone = $state(false);
  let streamCount = $state(0);
  let streamAbort = $state<AbortController | null>(null);
  let duration = $state<number | null>(null);
  let runError = $state("");
  let activeExplainAction = $state<"db" | "ai" | null>(null);
  let lastExecutedSql = $state("");

  // ── Chart tab (describe() — column metadata for charting) ─────────────────
  let describeColumns = $state<QueryColumnDescription[]>([]);
  let describeLoading = $state(false);
  let describeError = $state("");
  let describedForSql = $state<string | null>(null);
  let chartSpec = $state<ChartSpec | null>(null);

  // ── Result table modal (expand for wide/tall results) ──────────────────────
  let resultModalOpen = $state(false);

  // ── Explain options ───────────────────────────────────────────────────────
  let explainAnalyze = $state(false);
  let explainBuffers = $state(false);
  let showExplainOptions = $state(true);
  let explainAiThinking = $state(false);
  let explainAiExpanded = $state(false);
  let showAiPayload = $state(false);
  let aiUnavailable = $state(false);

  // ── AI assistant panel (NL→SQL + schema Q&A; merged from the old /ai page) ──
  let aiPanelOpen = $state(false);
  type AiPanelTab = "ask" | "schema";
  let aiPanelTab = $state<AiPanelTab>("ask");

  let aiAssistantAvailable = $state(true);
  let aiQuota = $state<AiQuotaResponse | null>(null);
  let aiQuotaModalOpen = $state(false);
  let aiThinking = $state(false);
  let aiThinkingWarned = $state(false);

  // Ask → SQL (writes into the `sql` editor state, never runs it)
  let aiPrompt = $state("");
  let aiAsking = $state(false);
  let aiAskError = $state("");
  let aiAskAbort: AbortController | null = null;

  // AI turn metadata captured at the moment `aiAsk` succeeded (task 29).
  // Snapshotted here rather than read live off `aiPrompt` / `aiThinking` so
  // the user can start typing a new prompt without disturbing the "Accept as
  // migration" affordance that belongs to the SQL currently in the editor.
  let aiSqlPrompt = $state<string | null>(null);
  let aiSqlUsedThinking = $state(false);
  let aiSqlAt = $state<string | null>(null); // ISO timestamp of the ask
  // The AI stream's raw output snapshot. Used to detect when the user has
  // hand-edited the editor: `aiGeneratedSqlAvailable` compares `sql` to this
  // and drops the "Accept as migration" affordance the moment they diverge —
  // once edited, the SQL is no longer AI SQL and `generated_by: "ai"` would
  // misclassify the source.
  let lastAiGeneratedSql = $state<string | null>(null);
  const aiGeneratedSqlAvailable = $derived(
    !!lastAiGeneratedSql && sql === lastAiGeneratedSql && !!aiSqlPrompt,
  );

  // Save-as-migration wiring (surface map § 4.5 "AI SQL", § 5). Fetchers
  // hand `MigrationSaveChangeModal` a direct wire to the migrations API.
  // classifyFailure returns `MigrationFailureType`, a subset of the modal's
  // `MigrationRecoveryKey | "not_found"` union; the save-change state maps
  // `not_found` onto `migration_not_found` itself.
  const migrationSaveChangeFetchers: SaveChangeFetchers = {
    validate: (connectionId, body, signal) =>
      api.engine.migrations.validate(connectionId, body, undefined, signal),
    create: (connectionId, body, signal) =>
      api.engine.migrations.create(connectionId, body, undefined, signal),
    classifyFailure: (failure: ApiFailure) =>
      api.engine.migrations.classifyFailure(failure) as MigrationRecoveryKey | "not_found",
  };

  let saveChangeRequest = $state<MigrationSaveChangePayload | null>(null);

  function openAcceptAsMigration() {
    if (!aiGeneratedSqlAvailable) return;
    saveChangeRequest = buildAiSqlSaveChangePayload(sql, {
      workspaceSlug: slug ?? "",
      connectionId: connId,
      suggestedLabel: suggestLabelFromPrompt(aiSqlPrompt),
      callerMetadata: {
        aiPrompt: aiSqlPrompt,
        useThinkingModel: aiSqlUsedThinking,
        generatedAt: aiSqlAt,
      },
    });
  }

  function closeSaveChangeRequest() {
    saveChangeRequest = null;
  }

  function handleSaveChangeSuccess() {
    // § 4.5 refresh targets are `["timeline","ai_task"]`. Timeline runs on
    // its own page via `event-refresh-dispatcher`. For `ai_task` we mark
    // the current AI-generated SQL as registered by clearing
    // `lastAiGeneratedSql` — `aiGeneratedSqlAvailable` derives to false and
    // the "Accept as migration" button disappears until the user asks the
    // AI again, so the same SQL cannot be registered twice.
    closeSaveChangeRequest();
    lastAiGeneratedSql = null;
    aiSqlPrompt = null;
    toast.success("Migration saved");
  }

  // Ask about a schema (read-only Q&A; never touches `sql`)
  let aiSchemas = $state<string[]>([]);
  let aiSchemasLoading = $state(false);
  let aiSelectedSchema = $state("");
  let aiSchemaQuestion = $state("");
  let aiSchemaAsking = $state(false);
  let aiSchemaAnswer = $state("");
  let aiSchemaError = $state("");
  let aiSchemaAbort: AbortController | null = null;

  async function loadAiStatus() {
    const [statusR, quotaR] = await Promise.all([api.ai.ai.status(), api.ai.ai.quota()]);
    if (statusR.ok) aiAssistantAvailable = statusR.data.available;
    if (quotaR.ok) aiQuota = quotaR.data;
  }

  async function loadAiSchemas() {
    if (aiSchemas.length || aiSchemasLoading) return;
    aiSchemasLoading = true;
    const res = await api.engine.schema.schemas(connId);
    if (res.ok) {
      aiSchemas = res.data.schemas;
      if (!aiSelectedSchema && aiSchemas.length) aiSelectedSchema = aiSchemas[0];
    }
    aiSchemasLoading = false;
  }

  function openAiPanel(tab: AiPanelTab = "ask") {
    savedPanel = false;
    historyPanel = false;
    aiPanelOpen = true;
    aiPanelTab = tab;
    if (tab === "schema") loadAiSchemas();
  }

  // Ask AI to write SQL for `aiPrompt` — streams straight into the editor's `sql`
  // state. AI never runs it; the user reviews and clicks the existing Run button.
  async function aiAsk() {
    if (!aiPrompt.trim() || aiAsking) return;
    if (!aiAssistantAvailable) { toast.error("AI is not available right now."); return; }
    if (aiQuota && aiQuota.remaining <= 0 && !aiQuota.unlimited) {
      toast.error("Quota exhausted", `Resets at ${new Date(aiQuota.resets_at).toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit" })}.`);
      return;
    }

    aiAskAbort?.abort();
    aiAskAbort = new AbortController();
    aiAsking = true;
    aiAskError = "";
    sql = "";
    // The previous AI-generated SQL (if any) is no longer in the editor —
    // clear the "Accept as migration" affordance before the new stream lands.
    lastAiGeneratedSql = null;
    aiSqlPrompt = null;

    // Snapshot the ask so `openAcceptAsMigration` uses the prompt that
    // produced the SQL — not whatever the user is typing next.
    const askedPrompt = aiPrompt.trim();
    const askedThinking = aiThinking;
    const askedAt = new Date().toISOString();

    const result = await api.ai.ai.generateSqlStream(
      connId,
      { natural_language: askedPrompt, use_thinking_model: askedThinking },
      {
        signal: aiAskAbort.signal,
        onError: (ev) => { aiAskError = ev.error ?? "Stream error"; },
      }
    );

    if (!result.ok) {
      if (result.meta.status === 429) {
        toast.error("Rate limited", "You're sending too fast. Try again shortly.");
      } else if (result.meta.status === 400 && result.error.error?.includes("cache")) {
        aiAskError = "Schema not synced yet — sync the connection's schema, then try again.";
      } else {
        scopedToast(result.meta.status, "AI error", result.error.error ?? "");
      }
      aiAsking = false;
      return;
    }

    for await (const ev of result.stream) {
      if (ev.type === "chunk") { sql += ev.text; continue; }
      if (ev.type === "done") break;
      if (ev.type === "error") { aiAskError = ev.error; break; }
    }

    aiAsking = false;
    aiAskAbort = null;
    if (sql.trim() && !aiAskError) {
      // Record the AI stream's output so `aiGeneratedSqlAvailable` reads
      // true until the user hand-edits the editor.
      lastAiGeneratedSql = sql;
      aiSqlPrompt = askedPrompt;
      aiSqlUsedThinking = askedThinking;
      aiSqlAt = askedAt;
      await loadAiStatus();
    }
  }

  function cancelAiAsk() {
    aiAskAbort?.abort();
    aiAsking = false;
    aiAskAbort = null;
  }

  // Ask a read-only question about the selected schema. Answer is prose only —
  // no SQL is executed and the editor's `sql` state is never touched.
  async function aiAskSchema() {
    if (!aiSchemaQuestion.trim() || !aiSelectedSchema || aiSchemaAsking) return;
    if (!aiAssistantAvailable) { toast.error("AI is not available right now."); return; }

    aiSchemaAbort?.abort();
    aiSchemaAbort = new AbortController();
    aiSchemaAsking = true;
    aiSchemaError = "";
    aiSchemaAnswer = "";

    const tablesRes = await api.engine.schema.tables(connId, { schema_name: aiSelectedSchema });
    const schemaSnapshot = tablesRes.ok
      ? { schema_name: aiSelectedSchema, tables: tablesRes.data.tables }
      : { schema_name: aiSelectedSchema };

    const result = await api.ai.ai.taskStream(
      connId,
      {
        task: "schema_assist",
        intent: aiSchemaQuestion.trim(),
        context: { schema_snapshot: schemaSnapshot },
        safety: { mode: "read_only_assistant", allow_execution: false, allow_destructive_sql: false },
      },
      {
        signal: aiSchemaAbort.signal,
        onError: (ev) => { aiSchemaError = ev.error ?? "Stream error"; },
      }
    );

    if (!result.ok) {
      aiSchemaError = result.error.error ?? "AI request failed.";
      aiSchemaAsking = false;
      return;
    }

    for await (const ev of result.stream) {
      if (ev.type === "chunk") { aiSchemaAnswer += ev.text; continue; }
      if (ev.type === "done") break;
      if (ev.type === "error") { aiSchemaError = ev.error; break; }
    }

    aiSchemaAsking = false;
    aiSchemaAbort = null;
  }

  function cancelAiAskSchema() {
    aiSchemaAbort?.abort();
    aiSchemaAsking = false;
    aiSchemaAbort = null;
  }

  const aiQuotaPct = $derived(
    aiQuota && !aiQuota.unlimited
      ? Math.round(((aiQuota.daily_limit - aiQuota.remaining) / aiQuota.daily_limit) * 100)
      : 0
  );

  function scopedToast(status: number | undefined, fallbackTitle: string, fallbackMessage?: string) {
    const scoped = workspaceScopedStatusMessage(status);
    if (scoped) toast.error(scoped.title, scoped.message);
    else toast.error(fallbackTitle, fallbackMessage);
  }

  // Single source of query-domain error copy, keyed off the layer's own failure
  // taxonomy (api.engine.query.classifyFailure) instead of ad-hoc status checks.
  function queryFailureMessage(res: ApiFailure, fallback: string): string {
    const kind = api.engine.query.classifyFailure(res);
    if (kind === "unauthorized") return "Your session has expired. Sign in again.";
    if (kind === "workspace_required") return "Select a workspace to run queries.";
    if (kind === "not_found") return "Connection not found.";
    if (kind === "validation") return "Please check the submitted fields.";
    if (kind === "service_unavailable") return "Service unavailable — try again.";
    return res.error.error ?? fallback;
  }

  // ── Save dialog ───────────────────────────────────────────────────────────
  let showSaveDialog = $state(false);
  let saveName = $state("");
  let saveDesc = $state("");
  let saveTags = $state<string[]>([]);
  let saveTagInput = $state("");
  let saveIsPublic = $state(false);
  let saving = $state(false);
  let saveNameEl = $state<HTMLInputElement | undefined>(undefined);

  function addSaveTag() {
    const tag = saveTagInput.trim();
    saveTagInput = "";
    if (!tag || saveTags.includes(tag)) return;
    if (saveTags.length >= 20) {
      toast.error("Too many tags", "Tags must be 20 items or fewer.");
      return;
    }
    saveTags = [...saveTags, tag];
  }

  function removeSaveTag(tag: string) {
    saveTags = saveTags.filter((t) => t !== tag);
  }

  $effect(() => {
    if (showSaveDialog) {
      // Defer so the element is mounted before we focus
      setTimeout(() => saveNameEl?.focus(), 0);
    }
  });

  // ── Panels (saved / history) ──────────────────────────────────────────────
  let savedPanel = $state(false);
  let historyPanel = $state(false);
  let savedQueries = $state<SavedQuery[]>([]);
  let savedTagFilter = $state<string | null>(null);
  const allSavedTags = $derived(
    Array.from(new Set(savedQueries.flatMap((q) => q.tags ?? []))).sort()
  );
  const filteredSaved = $derived(
    savedTagFilter ? savedQueries.filter((q) => q.tags?.includes(savedTagFilter as string)) : savedQueries
  );
  let historyItems = $state<QueryHistoryItem[]>([]);
  let loadingSaved = $state(false);
  let loadingHistory = $state(false);
  let loadingMoreHistory = $state(false);
  let historyOffset = $state(0);
  let historyHasMore = $state(true);
  const HISTORY_PAGE_SIZE = 50;
  let deletingSaved = $state<string | null>(null);
  let clearingHistory = $state(false);
  let confirmClearHistory = $state(false);

  // ── Result view ───────────────────────────────────────────────────────────
  type ResultTab = "table" | "json" | "explain" | "explain_ai" | "stream" | "chart";
  let resultTab = $state<ResultTab>("table");
  let rowLimit = $state(1000);

  // ── Save name query (quick-name field that pre-fills the save dialog) ───────
  let saveQueryName = $state("");

  // ── Append dialog (when importing from saved/history with existing content) ─
  let appendDialog = $state<{ source: "saved" | "history"; sql: string; name: string } | null>(null);

  // ── Derived ───────────────────────────────────────────────────────────────
  const isReadOnly = $derived(conn?.capabilities?.privileges?.is_read_only === true);
  const isWriteSQL = $derived(api.engine.query.isWriteStatement(sql));
  const blockRun = $derived(isReadOnly && isWriteSQL);
  // Display hint only — the server is the authority on the actual timeout (query.md:28).
  // Doc's entitlements table uses Explorer/Builder/Scale/Enterprise labels; billing's
  // canonical tier codes are explorer/team/business/enterprise. Builder == team, Scale == business.
  const TIER_TIMEOUTS: Record<string, number> = {
    explorer: 60,
    team: 300,
    business: 600,
    enterprise: 1200,
  };
  const tierTimeoutSeconds = $derived(() => {
    const tier = ($page.data?.workspace?.billing_tier ?? "explorer") as string;
    return TIER_TIMEOUTS[tier] ?? 60;
  });

  const resultRows = $derived(
    runMode === "stream" ? streamRows : result?.rows ?? []
  );
  const resultColumns = $derived(
    runMode === "stream" ? streamColumns : result?.columns ?? []
  );
  const hasResult = $derived(
    result !== null || explainResult !== null || explainAiResult !== null || streamRows.length > 0
  );
  const explainEligibility = $derived(api.engine.query.getExplainEligibility(sql));
  const canRunDbExplain = $derived(explainEligibility.isDmlExplainable);

  // ── Chart axis eligibility (derived from describe()'s column `kind`) ──────
  const chartXOptions = $derived(
    describeColumns.filter((c) => c.kind === "temporal" || c.kind === "categorical" || c.kind === "numeric")
  );
  const chartYOptions = $derived(describeColumns.filter((c) => c.kind === "numeric"));
  const chartGroupOptions = $derived(describeColumns.filter((c) => c.kind === "categorical"));
  const canChart = $derived(chartYOptions.length > 0 && chartXOptions.length > 0);

  async function loadDescribe() {
    const targetSql = lastExecutedSql;
    if (!targetSql || describedForSql === targetSql) return;
    describeLoading = true;
    describeError = "";
    try {
      const res = await api.engine.query.describe(connId, { sql: targetSql });
      if (res.ok) {
        if (res.data.error) {
          describeError = res.data.error;
          describeColumns = [];
        } else {
          describeColumns = res.data.columns;
          describedForSql = targetSql;
          if (describeColumns.length > 0) {
            const x = describeColumns.find((c) => c.kind === "temporal") ?? describeColumns.find((c) => c.kind === "categorical") ?? describeColumns[0];
            const y = describeColumns.find((c) => c.kind === "numeric");
            chartSpec = x && y ? { type: "bar", x: x.name, y: y.name } : null;
          }
        }
      } else {
        describeError = queryFailureMessage(res, "Couldn't load chart metadata.");
        describeColumns = [];
      }
    } catch {
      describeError = "Network error.";
      describeColumns = [];
    } finally {
      describeLoading = false;
    }
  }

  function selectChartTab() {
    resultTab = "chart";
    loadDescribe();
  }

  // Clears the results pane only — never touches the `sql` editor state.
  function resetResultState() {
    result = null;
    explainResult = null;
    explainAiResult = null;
    showAiPayload = false;
    streamRows = [];
    streamColumns = [];
    streamDone = false;
    streamCount = 0;
    duration = null;
    describeColumns = [];
    describeError = "";
    describedForSql = null;
    chartSpec = null;
  }

  function clearResults() {
    resetResultState();
    runError = "";
    resultTab = "table";
  }

  // ── Run SQL ───────────────────────────────────────────────────────────────
  async function runSQL() {
    const query = sql.trim();
    if (!query || running || streaming) return;
    // Defense in depth for Ctrl+Enter (SqlEditor's onrun) — the Run button is
    // already disabled via blockRun, but EXPLAIN itself is always side-effect
    // free (rolled back, query.md:386) so only execute/stream are gated.
    if (blockRun && runMode !== "explain") {
      runError = "This connection is read-only — write statements are blocked.";
      return;
    }
    // EXPLAIN is side-effect free (query.md:386) so it's exempt, same as blockRun above.
    if (lintHasError && runMode !== "explain") {
      runError = "Fix the SQL syntax error before running.";
      return;
    }
    runError = "";
    resetResultState();

    if (runMode === "execute") {
      running = true;
      lastExecutedSql = query;
      const start = Date.now();
      try {
        const res = await api.engine.query.execute(connId, {
          sql: query,
          requested_limit: rowLimit,
        });
        duration = Date.now() - start;
        if (res.ok) {
          result = res.data;
          resultTab = "table";
          if (res.data.error) {
            runError = res.data.error;
          } else if (res.data.truncated) {
            toast.warning("Results truncated", `Showing first ${res.data.row_count} rows. Add LIMIT to control this.`);
          }
        } else {
          runError = queryFailureMessage(res, "Query failed.");
          if (res.meta.status === 429) {
            scopedToast(res.meta.status, "Rate limited", "Slow down a bit.");
          }
        }
      } catch {
        runError = "Network error. Check your connection.";
      } finally {
        running = false;
      }
    } else if (runMode === "explain") {
      running = true;
      const start = Date.now();
      try {
        if (!canRunDbExplain) {
          runError = explainEligibility.reason ?? "DB EXPLAIN is only available for DML statements.";
          return;
        }
        activeExplainAction = "db";
        const res = await api.engine.query.explain(connId, {
          sql: query,
          analyze: explainAnalyze,
          buffers: explainBuffers,
        });
        duration = Date.now() - start;
        if (res.ok) {
          explainResult = res.data;
          resultTab = "explain";
        } else {
          runError = queryFailureMessage(res, "EXPLAIN failed.");
        }
      } catch {
        runError = "Network error.";
      } finally {
        activeExplainAction = null;
        running = false;
      }
    } else if (runMode === "stream") {
      streaming = true;
      currentPid = null;
      resultTab = "stream";
      const abort = new AbortController();
      streamAbort = abort;
      try {
        const streamResult = await api.engine.query.streamEvents(connId, {
          sql: query,
          chunk_size: 500,
        }, { signal: abort.signal });

        if (!streamResult.ok) {
          runError = queryFailureMessage(streamResult, "Stream failed.");
          streaming = false;
          streamAbort = null;
          return;
        }

        for await (const event of streamResult.stream) {
          if (abort.signal.aborted) break;

          if (event.type === "meta") {
            currentPid = event.pid;
          } else if (event.type === "chunk") {
            if (event.columns && streamColumns.length === 0) streamColumns = event.columns;
            if (event.rows) {
              streamRows = [...streamRows, ...event.rows];
              streamCount += event.rows.length;
            }
          } else if (event.type === "done") {
            streamDone = true;
          } else if (event.type === "error") {
            runError = event.error ?? "Stream error.";
          }
        }
      } catch (err) {
        if (!(err instanceof DOMException && err.name === "AbortError")) {
          runError = err instanceof Error ? err.message : "Stream failed.";
        }
      } finally {
        streaming = false;
        streamAbort = null;
        currentPid = null;
      }
    }
  }

  async function runExplainWithAi() {
    const query = sql.trim();
    if (!query || running || streaming || aiUnavailable) return;
    runError = "";
    result = null;
    explainResult = null;
    explainAiResult = null;
    duration = null;

    // Same pre-flight quota guard as the Ask-AI panel (aiAsk) — the doc warns
    // quota is debited even on a provider error, so don't fire a call we know
    // will be wasted (query.md:461). Thinking model costs 3x (query.md:428).
    if (aiQuota && !aiQuota.unlimited) {
      const cost = explainAiThinking ? 3 : 1;
      if (aiQuota.remaining < cost) {
        toast.error(
          "Quota exhausted",
          `Resets at ${new Date(aiQuota.resets_at).toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit" })}.`
        );
        return;
      }
    }

    running = true;
    activeExplainAction = "ai";
    const start = Date.now();
    try {
      const validation = api.engine.query.validateExplainAiInput({
        sql: query,
        use_thinking_model: explainAiThinking,
      });
      if (!validation.valid) {
        runError = validation.errors.join(" ");
        return;
      }

      const res = await api.engine.query.explainAi(connId, {
        sql: query,
        use_thinking_model: explainAiThinking,
      });
      duration = Date.now() - start;
      if (res.ok) {
        explainAiResult = res.data;
        resultTab = "explain_ai";
        aiUnavailable = false;
        explainAiExpanded = false;
        await loadAiStatus();
      } else {
        const kind = api.engine.query.classifyFailure(res);
        if (kind === "forbidden") {
          // A plain 403 here (not the workspace-context variant) means the
          // user is flagged/penalty-boxed — the doc blocks AI entirely for
          // them (query.md:38, 419, 457-458).
          aiUnavailable = true;
          runError = "AI features are disabled for your account.";
        } else {
          runError = queryFailureMessage(res, "AI explain failed.");
          aiUnavailable = kind === "service_unavailable";
        }
      }
    } catch {
      runError = "Network error.";
    } finally {
      activeExplainAction = null;
      running = false;
    }
  }

  async function cancelQuery() {
    if (streamAbort) {
      streamAbort.abort();
    }
    if (currentPid) {
      try {
        const res = await api.engine.query.cancel(connId, currentPid);
        if (res.ok) {
          // Doc: message is always safe to display regardless of cancelled outcome (query.md:306).
          toast.info(res.data.message);
        } else if (api.engine.query.classifyFailure(res) === "forbidden") {
          toast.error("Couldn't cancel", "You can only cancel your own queries.");
        } else {
          toast.error("Couldn't cancel", queryFailureMessage(res, "Cancellation failed."));
        }
      } catch {
        toast.error("Network error");
      }
    }
    streaming = false;
    running = false;
    currentPid = null;
    activeExplainAction = null;
  }

  // ── Save query ────────────────────────────────────────────────────────────
  async function saveQuery() {
    if (!saveName.trim()) return;
    saving = true;
    try {
      const res = await api.engine.query.save(connId, {
        name: saveName.trim(),
        sql: sql.trim(),
        description: saveDesc.trim() || undefined,
        tags: saveTags.length ? saveTags : undefined,
        is_public: saveIsPublic,
      });
      if (res.ok) {
        toast.success("Query saved", saveName.trim());
        showSaveDialog = false;
        saveName = "";
        saveDesc = "";
        saveTags = [];
        saveTagInput = "";
        saveIsPublic = false;
        if (savedPanel) loadSaved();
      } else {
        scopedToast(res.meta.status, "Couldn't save query", queryFailureMessage(res, "Save failed."));
      }
    } catch {
      toast.error("Network error");
    } finally {
      saving = false;
    }
  }

  // ── Load saved queries ────────────────────────────────────────────────────
  async function loadSaved() {
    loadingSaved = true;
    try {
      const res = await api.engine.query.saved(connId);
      if (res.ok) savedQueries = res.data.saved ?? [];
    } catch {
      // silent
    } finally {
      loadingSaved = false;
    }
  }

  async function deleteSaved(id: string) {
    deletingSaved = id;
    try {
      const res = await api.engine.query.deleteSaved(connId, id);
      if (res.ok) {
        savedQueries = savedQueries.filter((q) => q.id !== id);
        toast.success("Query deleted");
      } else if (api.engine.query.classifyFailure(res) === "not_found") {
        // 2026-06-27: delete now enforces created_by ownership; a 404 here may
        // mean "belongs to another member," not "already gone" (query.md:838-844).
        toast.error("Saved query not found", "It may belong to another member or was already removed.");
        savedQueries = savedQueries.filter((q) => q.id !== id);
      } else {
        scopedToast(res.meta.status, "Couldn't delete", queryFailureMessage(res, "Delete failed."));
      }
    } catch {
      toast.error("Network error");
    } finally {
      deletingSaved = null;
    }
  }

  // ── Load history ──────────────────────────────────────────────────────────
  async function loadHistory() {
    loadingHistory = true;
    historyOffset = 0;
    try {
      const res = await api.engine.query.history(connId, { limit: HISTORY_PAGE_SIZE, offset: 0 });
      if (res.ok) {
        historyItems = res.data.history ?? [];
        historyHasMore = historyItems.length === HISTORY_PAGE_SIZE;
        historyOffset = historyItems.length;
      } else {
        scopedToast(res.meta.status, "Couldn't load history", queryFailureMessage(res, "History unavailable."));
      }
    } catch {
      toast.error("Network error");
    } finally {
      loadingHistory = false;
    }
  }

  async function loadMoreHistory() {
    if (loadingMoreHistory || !historyHasMore) return;
    loadingMoreHistory = true;
    try {
      const res = await api.engine.query.history(connId, {
        limit: HISTORY_PAGE_SIZE,
        offset: historyOffset,
      });
      if (res.ok) {
        const page = res.data.history ?? [];
        historyItems = [...historyItems, ...page];
        historyHasMore = page.length === HISTORY_PAGE_SIZE;
        historyOffset += page.length;
      } else {
        scopedToast(res.meta.status, "Couldn't load more history", queryFailureMessage(res, "History unavailable."));
      }
    } catch {
      toast.error("Network error");
    } finally {
      loadingMoreHistory = false;
    }
  }

  async function clearHistory() {
    clearingHistory = true;
    try {
      const res = await api.engine.query.clearHistory(connId);
      if (res.ok) {
        historyItems = [];
        historyOffset = 0;
        historyHasMore = false;
        confirmClearHistory = false;
        toast.success("History cleared");
      } else {
        scopedToast(res.meta.status, "Couldn't clear history", queryFailureMessage(res, "Clear failed."));
      }
    } catch {
      toast.error("Network error");
    } finally {
      clearingHistory = false;
    }
  }

  // ── Import query into editor ───────────────────────────────────────────────
  function importSQL(importedSql: string, name: string, source: "saved" | "history") {
    if (!sql.trim() || sql.trim().startsWith("--")) {
      // Editor is empty-ish — just replace
      sql = importedSql;
      closePanels();
      return;
    }
    // Ask user what to do
    appendDialog = { source, sql: importedSql, name };
  }

  function doReplace() {
    if (!appendDialog) return;
    sql = appendDialog.sql;
    appendDialog = null;
    closePanels();
  }

  function doAppend() {
    if (!appendDialog) return;
    sql = sql.trimEnd() + "\n\n" + appendDialog.sql;
    appendDialog = null;
    closePanels();
  }

  function closePanels() {
    savedPanel = false;
    historyPanel = false;
  }

  // ── Toggle panels ─────────────────────────────────────────────────────────
  function toggleSaved() {
    if (historyPanel) historyPanel = false;
    if (aiPanelOpen) aiPanelOpen = false;
    savedPanel = !savedPanel;
    if (savedPanel) loadSaved();
  }

  function toggleHistory() {
    if (savedPanel) savedPanel = false;
    if (aiPanelOpen) aiPanelOpen = false;
    historyPanel = !historyPanel;
    if (historyPanel) loadHistory();
  }

  // ── Format helpers ────────────────────────────────────────────────────────
  function fmtMs(ms: number): string {
    if (ms < 1000) return `${ms}ms`;
    return `${(ms / 1000).toFixed(2)}s`;
  }

  function fmtDate(iso: string): string {
    try {
      return new Date(iso).toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      });
    } catch {
      return iso;
    }
  }

  function cellDisplay(val: unknown): string {
    if (val === null || val === undefined) return "NULL";
    if (typeof val === "object") return JSON.stringify(val);
    return String(val);
  }

  function isNull(val: unknown): boolean {
    return val === null || val === undefined;
  }

  function truncateSQL(s: string, max = 80): string {
    const clean = s.replace(/\s+/g, " ").trim();
    return clean.length > max ? clean.slice(0, max) + "…" : clean;
  }

  // ── Cleanup ───────────────────────────────────────────────────────────────
  onDestroy(() => {
    if (streamAbort) streamAbort.abort();
    aiAskAbort?.abort();
    aiSchemaAbort?.abort();
  });

  onMount(() => {
    loadAiStatus();
  });
</script>

<svelte:head>
  <title>Queries — {conn?.name ?? "Connection"}{slug ? ` · ${slug}` : ""}</title>
</svelte:head>

<!-- ── AI quota modal ── -->
{#if aiQuotaModalOpen}
  <AiQuotaModal workspaceSlug={slug ?? ""} onclose={() => (aiQuotaModalOpen = false)} />
{/if}

<!-- ── Accept-as-migration modal (task 29) ── -->
{#if saveChangeRequest}
  {@const request = saveChangeRequest}
  <MigrationSaveChangeModal
    payload={request}
    fetchers={migrationSaveChangeFetchers}
    onSuccess={handleSaveChangeSuccess}
    onClose={closeSaveChangeRequest}
  />
{/if}

<!-- ── Append/Replace dialog ── -->
{#if appendDialog}
  <div class="overlay" role="dialog" aria-modal="true" aria-label="Import query">
    <div class="dialog dialog--sm">
      <div class="dialog__head">
        <h3 class="dialog__title">Import "{appendDialog.name}"</h3>
      </div>
      <div class="dialog__body">
        <p class="dialog__desc">
          You've already got something in the editor. What do you want to do?
        </p>
      </div>
      <div class="dialog__footer">
        <button class="btn btn-danger-ghost" onclick={() => (appendDialog = null)}>Cancel</button>
        <button class="btn btn-secondary" onclick={doAppend}>Append to bottom</button>
        <button class="btn btn-primary" onclick={doReplace}>Replace editor</button>
      </div>
    </div>
  </div>
{/if}

<!-- ── Save dialog ── -->
{#if showSaveDialog}
  <div class="overlay" role="dialog" aria-modal="true" aria-label="Save query">
    <div class="dialog dialog--sm">
      <div class="dialog__head">
        <h3 class="dialog__title">Save query</h3>
        <button class="icon-close" aria-label="Close" onclick={() => (showSaveDialog = false)}>
          <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
            <path d="M2 2l10 10M12 2L2 12" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>
          </svg>
        </button>
      </div>
      <div class="dialog__body">
        <div class="field">
          <label class="field__label" for="save-name">Query name</label>
          <input
            id="save-name"
            type="text"
            bind:this={saveNameEl}
            bind:value={saveName}
            placeholder="e.g. Active users last 30 days"
            class="field__input"
            onkeydown={(e) => { if (e.key === "Enter") saveQuery(); }}
          />
        </div>
        <div class="field" style="margin-top: 0.875rem;">
          <label class="field__label" for="save-desc">Description (optional)</label>
          <textarea
            id="save-desc"
            bind:value={saveDesc}
            placeholder="What does this query do?"
            class="field__textarea"
            rows="2"
          ></textarea>
        </div>
        <div class="field" style="margin-top: 0.875rem;">
          <label class="field__label" for="save-tags">Tags (optional)</label>
          <div class="tag-input-row">
            {#each saveTags as tag (tag)}
              <span class="tag-chip">
                {tag}
                <button
                  type="button"
                  class="tag-chip__remove"
                  aria-label="Remove tag {tag}"
                  onclick={() => removeSaveTag(tag)}
                >×</button>
              </span>
            {/each}
            <input
              id="save-tags"
              type="text"
              bind:value={saveTagInput}
              placeholder={saveTags.length ? "" : "e.g. users, analytics"}
              class="tag-input"
              onkeydown={(e) => {
                if (e.key === "Enter" || e.key === ",") { e.preventDefault(); addSaveTag(); }
                else if (e.key === "Backspace" && !saveTagInput && saveTags.length) removeSaveTag(saveTags[saveTags.length - 1]);
              }}
              onblur={addSaveTag}
            />
          </div>
        </div>
        <div class="field field--row" style="margin-top: 0.875rem;">
          <label class="visibility-toggle">
            <input type="radio" name="save-visibility" checked={!saveIsPublic} onchange={() => (saveIsPublic = false)} />
            Private
          </label>
          <label class="visibility-toggle">
            <input type="radio" name="save-visibility" checked={saveIsPublic} onchange={() => (saveIsPublic = true)} />
            Public to workspace
          </label>
        </div>
        <div class="sql-preview">
          <code>{truncateSQL(sql, 160)}</code>
        </div>
      </div>
      <div class="dialog__footer">
        <button class="btn btn-ghost-sm" onclick={() => (showSaveDialog = false)}>Cancel</button>
        <button class="btn btn-primary" onclick={saveQuery} disabled={saving || !saveName.trim()}>
          {saving ? "Saving…" : "Save query"}
        </button>
      </div>
    </div>
  </div>
{/if}

{#snippet resultTableSnippet(rows: Record<string, unknown>[], columns: string[])}
  <div class="result-table-wrap">
    <table class="result-table">
      <thead>
        <tr>
          <th class="row-num-head">#</th>
          {#each columns as col (col)}
            <th>{col}</th>
          {/each}
        </tr>
      </thead>
      <tbody>
        {#each rows as row, rowIdx (rowIdx)}
          <tr>
            <td class="row-num">{rowIdx + 1}</td>
            {#each columns as col (col)}
              <td class:null-cell={isNull(row[col])}>{cellDisplay(row[col])}</td>
            {/each}
          </tr>
        {/each}
      </tbody>
    </table>
    {#if rows.length === 0 && !running}
      <div class="table-empty">
        <svg width="28" height="28" viewBox="0 0 28 28" fill="none">
          <rect x="3" y="3" width="22" height="22" rx="2" stroke="var(--border-strong)" stroke-width="1.3"/>
          <path d="M3 9h22" stroke="var(--border-strong)" stroke-width="1.3"/>
        </svg>
        <p>No rows returned.</p>
      </div>
    {/if}
  </div>
{/snippet}

{#if resultModalOpen}
  <Modal title="Query result" size="lg" onclose={() => (resultModalOpen = false)}>
    {#snippet body()}
      <div class="result-modal-body">
        <div class="result-modal-meta">
          {#if duration !== null}
            <span class="meta-chip">{fmtMs(duration)}</span>
          {/if}
          <span class="meta-chip">{resultRows.length} rows</span>
          <span class="meta-chip">{resultColumns.length} cols</span>
        </div>
        {@render resultTableSnippet(resultRows, resultColumns)}
      </div>
    {/snippet}
    {#snippet footer()}
      <button
        class="btn btn-secondary btn-sm"
        onclick={() => {
          navigator.clipboard.writeText(JSON.stringify(resultRows, null, 2));
          toast.success("Copied JSON");
        }}
      >
        Copy JSON
      </button>
      <button class="btn btn-primary btn-sm" onclick={() => (resultModalOpen = false)}>Close</button>
    {/snippet}
  </Modal>
{/if}

<!-- ── Main layout ── -->
<div class="qp">

  <!-- ── TOP BAR ── -->
  <div class="qp__topbar">
    <div class="qp__topbar-left">
      <!-- Run mode tabs -->
      <div class="mode-tabs">
        {#each (["execute", "explain", "stream"] as RunMode[]) as mode (mode)}
          <button
            class="mode-tab {runMode === mode ? 'mode-tab--active' : ''}"
            onclick={() => {
              runMode = mode;
              if (mode === "explain") showExplainOptions = true;
            }}
          >
            {#if mode === "execute"}
              <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
                <path d="M3 2.5l6 3.5-6 3.5V2.5z" fill="currentColor"/>
              </svg>
              Run
            {:else if mode === "explain"}
              <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
                <path d="M2 3h8M2 6h5M2 9h3" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/>
                <path d="M9 7.5l2 1.5-2 1.5" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"/>
              </svg>
              Explain
            {:else}
              <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
                <path d="M1 6l3-3 2 2 2-4 3 4" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"/>
              </svg>
              Stream
            {/if}
          </button>
        {/each}
      </div>

      <!-- Explain options (only shown when in explain mode) -->
      {#if runMode === "explain"}
        <button
          class="explain-opts-toggle {showExplainOptions ? 'explain-opts-toggle--active' : ''}"
          onclick={() => (showExplainOptions = !showExplainOptions)}
          title="Toggle explain options"
          aria-expanded={showExplainOptions}
        >
          <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
            <circle cx="6" cy="6" r="4.5" stroke="currentColor" stroke-width="1.2"/>
            <path d="M6 3.5v1.5M6 7v.5" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/>
          </svg>
          Options
        </button>
        {#if showExplainOptions}
          <div class="explain-opts">
            <label class="check-label">
              <input type="checkbox" bind:checked={explainAnalyze}/>
              ANALYZE
            </label>
            <label class="check-label">
              <input type="checkbox" bind:checked={explainBuffers}/>
              BUFFERS
            </label>
            {#if explainAnalyze}
              <span class="explain-warn">Runs the query on real data</span>
            {:else if explainBuffers}
              <span class="explain-warn">BUFFERS is ignored unless ANALYZE is enabled</span>
            {/if}
          </div>
        {/if}
        {#if !canRunDbExplain}
          <span class="explain-warn explain-warn--hard">
            Native EXPLAIN disabled: {explainEligibility.reason ?? "Only DML statements are supported."}
          </span>
        {/if}
      {/if}

      <!-- Row limit (execute mode) -->
      {#if runMode === "execute"}
        <div class="limit-row">
          <label class="limit-label" for="row-limit">Limit</label>
          <select id="row-limit" class="limit-select" bind:value={rowLimit}>
            <option value={100}>100</option>
            <option value={500}>500</option>
            <option value={1000}>1,000</option>
            <option value={5000}>5,000</option>
            <option value={10000}>10,000</option>
            <option value={25000}>25,000</option>
            <option value={50000}>50,000</option>
          </select>
          <span class="limit-label">rows</span>
        </div>
      {/if}

      {#if running || streaming}
        <div class="running-indicator">
          <span class="run-dot"></span>
          {#if streaming}
            {streamCount} rows streamed
          {:else if activeExplainAction === "ai"}
            Explaining with AI…
          {:else}
            Running…
          {/if}
        </div>
      {/if}
    </div>

    <div class="qp__topbar-right">
      <!-- Timeout badge -->
      <span class="timeout-badge" title="Your plan's query timeout">
        <svg width="10" height="10" viewBox="0 0 10 10" fill="none">
          <circle cx="5" cy="5" r="4" stroke="currentColor" stroke-width="1"/>
          <path d="M5 3v2.5l1.5 1" stroke="currentColor" stroke-width="1" stroke-linecap="round"/>
        </svg>
        {tierTimeoutSeconds()}s timeout
      </span>

      <!-- Panel toggles -->
      <button
        class="panel-toggle {historyPanel ? 'panel-toggle--active' : ''}"
        onclick={toggleHistory}
        title="Query history"
      >
        <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
          <circle cx="7" cy="7" r="5.5" stroke="currentColor" stroke-width="1.2"/>
          <path d="M7 4v3.5L9 9" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/>
        </svg>
        History
      </button>

      <button
        class="panel-toggle {savedPanel ? 'panel-toggle--active' : ''}"
        onclick={toggleSaved}
        title="Saved queries"
      >
        <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
          <path d="M2 2h10v10l-5-3-5 3V2z" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/>
        </svg>
        Saved
      </button>

      <button
        class="panel-toggle panel-toggle--ai {aiPanelOpen ? 'panel-toggle--active' : ''}"
        onclick={() => (aiPanelOpen ? (aiPanelOpen = false) : openAiPanel())}
        disabled={aiUnavailable}
        title={aiUnavailable ? "AI features are disabled for your account." : "AI assistant"}
      >
        <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
          <path d="M7 1.5l1.2 2.3 2.6.4-1.9 1.8.5 2.5L7 7.3 4.6 8.5l.5-2.5L3.2 4.2l2.6-.4L7 1.5z" fill="currentColor"/>
        </svg>
        Ask AI
      </button>

      <!-- Quick name + Save button -->
      <input
        type="text"
        class="quick-name-input"
        bind:value={saveQueryName}
        placeholder="Query name…"
        aria-label="Query name for saving"
      />
      <button
        class="btn btn-secondary btn-sm"
        onclick={() => {
          showSaveDialog = true;
          saveName = saveQueryName;
          saveDesc = "";
          saveTags = [];
          saveTagInput = "";
          saveIsPublic = false;
        }}
        disabled={!sql.trim()}
      >
        <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
          <path d="M2 2h8v8l-4-2.5L2 10V2z" stroke="currentColor" stroke-width="1.1" stroke-linejoin="round"/>
        </svg>
        Save
      </button>

      <!-- Run / Cancel -->
      {#if running || streaming}
        <button class="btn btn-danger btn-sm" onclick={cancelQuery}>
          <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
            <rect x="3" y="3" width="6" height="6" rx="1" fill="currentColor"/>
          </svg>
          Cancel
        </button>
      {:else if runMode === "explain"}
        <label class="ai-thinking-toggle" title="Use a deeper reasoning model for AI explain">
          <input type="checkbox" bind:checked={explainAiThinking} disabled={aiUnavailable} />
          Deeper reasoning mode
        </label>
        <button
          class="btn btn-run btn-sm"
          onclick={runSQL}
          disabled={!sql.trim() || !canRunDbExplain}
          title={!canRunDbExplain ? (explainEligibility.reason ?? "Only DML can be explained natively.") : "Database EXPLAIN"}
        >
          <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
            <path d="M2 3h8M2 6h5M2 9h3" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/>
            <path d="M9 7.5l2 1.5-2 1.5" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"/>
          </svg>
          Explain Plan
        </button>
        <button
          class="btn btn-ai btn-sm"
          onclick={runExplainWithAi}
          disabled={!sql.trim() || aiUnavailable}
          title={aiUnavailable ? "AI is currently unavailable" : "AI plain-English explanation"}
        >
          <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
            <path d="M6 1.5l1.2 2.3 2.6.4-1.9 1.8.5 2.5L6 7.3 3.6 8.5l.5-2.5L2.2 4.2l2.6-.4L6 1.5z" fill="currentColor"/>
          </svg>
          Explain with AI
        </button>
      {:else}
        <button
          class="btn btn-run btn-sm"
          onclick={runSQL}
          disabled={!sql.trim() || blockRun || lintHasError}
          title={blockRun
            ? "This connection is read-only — write statements are blocked."
            : lintHasError
              ? "Fix the SQL syntax error before running."
              : "Ctrl+Enter"}
        >
          <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
            <path d="M2 2l8 4-8 4V2z" fill="currentColor"/>
          </svg>
          {runButtonLabel(runMode)}
          <span class="kbd">⌘↵</span>
        </button>
      {/if}
    </div>
  </div>

  <!-- ── MAIN BODY: editor + results + panels ── -->
  <div class="qp__body">

    <!-- ── EDITOR + RESULTS ── -->
    <div class="qp__editor-area">

      <!-- Editor -->
      <div class="editor-wrap">
        <SqlEditor
          bind:value={sql}
          placeholder="-- Write your SQL here
-- Ctrl+Enter or Cmd+Enter to run"
          onrun={runSQL}
          onlint={(hasError) => (lintHasError = hasError)}
        />
      </div>

      <!-- ── RESULTS AREA ── -->
      {#if runError}
        <div class="result-error">
          <div class="result-error__icon">
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
              <circle cx="8" cy="8" r="6.5" stroke="var(--error)" stroke-width="1.3"/>
              <path d="M8 5v3.5M8 10.5v.5" stroke="var(--error)" stroke-width="1.4" stroke-linecap="round"/>
            </svg>
          </div>
          <div class="result-error__body">
            <p class="result-error__title">Query error</p>
            <pre class="result-error__msg">{runError}</pre>
          </div>
        </div>
      {/if}

      {#if hasResult}
        <!-- Result tabs + meta bar -->
        <div class="result-bar">
          <div class="result-tabs">
            {#if runMode !== "explain" && runMode !== "stream"}
              <button
                class="result-tab {resultTab === 'table' ? 'result-tab--active' : ''}"
                onclick={() => (resultTab = "table")}
              >
                Table
                {#if result?.row_count !== undefined}
                  <span class="result-tab__count">{result.row_count}</span>
                {/if}
              </button>
              <button
                class="result-tab {resultTab === 'json' ? 'result-tab--active' : ''}"
                onclick={() => (resultTab = "json")}
              >
                JSON
              </button>
              {#if result && !result.error}
                <button
                  class="result-tab {resultTab === 'chart' ? 'result-tab--active' : ''}"
                  onclick={selectChartTab}
                >
                  Chart
                </button>
              {/if}
            {/if}
            {#if runMode === "explain" && (explainResult || explainAiResult)}
              {#if explainResult}
                <button
                  class="result-tab {resultTab === 'explain' ? 'result-tab--active' : ''}"
                  onclick={() => (resultTab = "explain")}
                >
                  Query Plan
                </button>
              {/if}
              {#if explainAiResult}
                <button
                  class="result-tab result-tab--ai {resultTab === 'explain_ai' ? 'result-tab--active' : ''}"
                  onclick={() => (resultTab = "explain_ai")}
                >
                  AI Explain
                </button>
              {/if}
            {/if}
            {#if runMode === "stream"}
              <button class="result-tab result-tab--active">
                Stream
                {#if streamCount > 0}
                  <span class="result-tab__count">{streamCount}</span>
                {/if}
              </button>
            {/if}
          </div>

          <div class="result-meta">
            {#if duration !== null}
              <span class="meta-chip">
                <svg width="10" height="10" viewBox="0 0 10 10" fill="none">
                  <circle cx="5" cy="5" r="4" stroke="currentColor" stroke-width="1"/>
                  <path d="M5 3v2L6.5 6.5" stroke="currentColor" stroke-width="1" stroke-linecap="round"/>
                </svg>
                {fmtMs(duration)}
              </span>
            {/if}
            {#if result?.truncated}
              <span class="meta-chip meta-chip--warn">
                <svg width="10" height="10" viewBox="0 0 10 10" fill="none">
                  <path d="M5 1L9 9H1L5 1z" stroke="currentColor" stroke-width="1" stroke-linejoin="round"/>
                  <path d="M5 4v2M5 7.5v.5" stroke="currentColor" stroke-width="1" stroke-linecap="round"/>
                </svg>
                Truncated to {result.row_count}
              </span>
            {/if}
            {#if streamDone}
              <span class="meta-chip meta-chip--ok">Done</span>
            {:else if streaming}
              <span class="meta-chip meta-chip--live">
                <span class="live-dot"></span>
                Live
              </span>
            {/if}

            {#if (resultTab === "table" || runMode === "stream") && resultColumns.length > 0}
              <span class="meta-chip">
                {resultColumns.length} col{resultColumns.length !== 1 ? "s" : ""}
              </span>
              <button class="meta-btn" onclick={() => (resultModalOpen = true)} title="Expand to full-screen table">
                Expand
              </button>
            {/if}

            <!-- Copy JSON -->
            {#if resultTab === "json" && result}
              <button
                class="meta-btn"
                onclick={() => {
                  navigator.clipboard.writeText(JSON.stringify(result?.rows, null, 2));
                  toast.success("Copied JSON");
                }}
              >
                Copy JSON
              </button>
            {/if}

            <button class="meta-btn" onclick={clearResults} disabled={running || streaming} title="Clear results (keeps the editor)">
              Clear
            </button>
          </div>
        </div>

        <!-- Result content -->
        <div class="result-content">
          {#if resultTab === "table" && resultColumns.length > 0}
            {@render resultTableSnippet(resultRows, resultColumns)}

          {:else if resultTab === "json" && result}
            <div class="json-wrap">
              <pre class="json-block">{JSON.stringify(result.rows, null, 2)}</pre>
            </div>

          {:else if resultTab === "chart" && result}
            <div class="chart-wrap">
              {#if describeLoading}
                <div class="chart-status">
                  <div class="stream-waiting__pulse"></div>
                  <p>Reading column types…</p>
                </div>
              {:else if describeError}
                <div class="chart-status chart-status--error">
                  <p>{describeError}</p>
                </div>
              {:else if !canChart}
                <div class="chart-status">
                  <p>No numeric column to plot.</p>
                </div>
              {:else if chartSpec}
                <div class="chart-builder">
                  <div class="chart-controls">
                    <div class="chart-type-tabs">
                      {#each (["bar", "line", "area", "scatter"] as ChartType[]) as t (t)}
                        <button
                          class="chart-type-tab {chartSpec.type === t ? 'chart-type-tab--active' : ''}"
                          onclick={() => chartSpec && (chartSpec = { ...chartSpec, type: t })}
                        >
                          {t[0].toUpperCase() + t.slice(1)}
                        </button>
                      {/each}
                    </div>
                    <label class="chart-axis-field">
                      <span class="limit-label">X</span>
                      <select
                        class="limit-select"
                        value={chartSpec.x}
                        onchange={(e) => chartSpec && (chartSpec = { ...chartSpec, x: e.currentTarget.value })}
                      >
                        {#each chartXOptions as c (c.name)}
                          <option value={c.name}>{c.name}</option>
                        {/each}
                      </select>
                    </label>
                    <label class="chart-axis-field">
                      <span class="limit-label">Y</span>
                      <select
                        class="limit-select"
                        value={chartSpec.y}
                        onchange={(e) => chartSpec && (chartSpec = { ...chartSpec, y: e.currentTarget.value })}
                      >
                        {#each chartYOptions as c (c.name)}
                          <option value={c.name}>{c.name}</option>
                        {/each}
                      </select>
                    </label>
                    {#if chartGroupOptions.length > 0}
                      <label class="chart-axis-field">
                        <span class="limit-label">Group</span>
                        <select
                          class="limit-select"
                          value={chartSpec.group ?? ""}
                          onchange={(e) => chartSpec && (chartSpec = { ...chartSpec, group: e.currentTarget.value || undefined })}
                        >
                          <option value="">None</option>
                          {#each chartGroupOptions as c (c.name)}
                            <option value={c.name}>{c.name}</option>
                          {/each}
                        </select>
                      </label>
                    {/if}
                  </div>
                  <QueryChart rows={result.rows} columns={describeColumns} spec={chartSpec} />
                </div>
              {/if}
            </div>

          {:else if resultTab === "explain" && runMode === "explain" && explainResult}
            <div class="explain-wrap">
              <div class="explain-text">
                <pre class="explain-plan-text">{explainResult.text_plan ?? JSON.stringify(explainResult.plan, null, 2)}</pre>
              </div>
            </div>

          {:else if resultTab === "explain_ai" && runMode === "explain" && explainAiResult}
            <div class="explain-ai">
              <div class="explain-ai__head">
                <span class="meta-chip meta-chip--ai">AI Explain</span>
                {#if explainAiThinking}
                  <span class="meta-chip">Deeper reasoning mode</span>
                {/if}
                <span class="meta-chip">Model: {explainAiResult.model}</span>
                <button class="meta-btn" onclick={() => (explainAiExpanded = !explainAiExpanded)}>
                  {explainAiExpanded ? "Collapse" : "Expand"}
                </button>
                {#if explainAiResult.payload}
                  <button class="meta-btn" onclick={() => (showAiPayload = !showAiPayload)}>
                    {showAiPayload ? "Hide debug payload" : "Show debug payload"}
                  </button>
                {/if}
              </div>
              <div class="explain-ai__text {explainAiExpanded ? 'explain-ai__text--expanded' : ''}">
                <MarkdownRenderer source={explainAiResult.explanation} />
              </div>
              {#if showAiPayload && explainAiResult.payload}
                <pre class="json-block">{JSON.stringify(explainAiResult.payload, null, 2)}</pre>
              {/if}
            </div>

          {:else if runMode === "stream"}
            {#if streamColumns.length > 0}
              {@render resultTableSnippet(streamRows, streamColumns)}
            {:else if streaming}
              <div class="stream-waiting">
                <div class="stream-waiting__pulse"></div>
                <p>Waiting for data…</p>
              </div>
            {/if}
          {/if}
        </div>

      {:else if !runError && !running && !streaming}
        <!-- Empty state: no results yet -->
        <div class="empty-result">
          <div class="empty-result__hint">
            <span class="hint-key">Ctrl</span>
            <span class="hint-plus">+</span>
            <span class="hint-key">Enter</span>
            <span class="hint-text">to run</span>
          </div>
          <p class="empty-result__sub">
            Results show up here. Try <code>SELECT * FROM your_table LIMIT 10;</code>
          </p>
        </div>

      {:else if running || streaming}
        <div class="running-result">
          <div class="running-result__spinner">
            <svg width="32" height="32" viewBox="0 0 32 32" fill="none" class="spin">
              <circle cx="16" cy="16" r="13" stroke="var(--border)" stroke-width="2.5"/>
              <path d="M16 3a13 13 0 0 1 13 13" stroke="var(--brand)" stroke-width="2.5" stroke-linecap="round"/>
            </svg>
          </div>
          <p>
            {#if runMode === "stream"}
              Streaming rows — {streamCount} so far
            {:else if activeExplainAction === "ai"}
              Generating AI explanation…
            {:else}
              Running your query…
            {/if}
          </p>
          <p class="running-result__sub">
            {runMode === "stream" ? "Cancel to stop." : `Times out after ${tierTimeoutSeconds()}s.`}
          </p>
        </div>
      {/if}
    </div>

    <!-- ── SAVED PANEL ── -->
    {#if savedPanel}
      <aside class="side-panel" aria-label="Saved queries">
        <div class="side-panel__head">
          <h2 class="side-panel__title">
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
              <path d="M2 2h10v10l-5-3-5 3V2z" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/>
            </svg>
            Saved queries
          </h2>
          <button class="side-panel__close" aria-label="Close" onclick={() => (savedPanel = false)}>
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
              <path d="M2 2l10 10M12 2L2 12" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>
            </svg>
          </button>
        </div>

        <div class="side-panel__body">
          {#if loadingSaved}
            <div class="panel-loading">
              {#each { length: 4 } as _, i (i)}
                <div class="panel-skel">
                  <div class="skel" style="width: 70%; height: 13px; border-radius: 4px;"></div>
                  <div class="skel" style="width: 90%; height: 10px; border-radius: 4px; margin-top: 5px;"></div>
                </div>
              {/each}
            </div>
          {:else if savedQueries.length === 0}
            <div class="panel-empty">
              <svg width="28" height="28" viewBox="0 0 28 28" fill="none">
                <path d="M4 4h20v20l-10-6-10 6V4z" stroke="var(--border-strong)" stroke-width="1.3" stroke-linejoin="round"/>
              </svg>
              <p>No saved queries yet.</p>
              <p class="panel-empty__sub">Hit "Save" after writing a query you like.</p>
            </div>
          {:else}
            {#if allSavedTags.length > 0}
              <div class="tag-filter-row">
                <button
                  class="tag-filter-chip {savedTagFilter === null ? 'tag-filter-chip--active' : ''}"
                  onclick={() => (savedTagFilter = null)}
                >
                  All
                </button>
                {#each allSavedTags as tag (tag)}
                  <button
                    class="tag-filter-chip {savedTagFilter === tag ? 'tag-filter-chip--active' : ''}"
                    onclick={() => (savedTagFilter = savedTagFilter === tag ? null : tag)}
                  >
                    {tag}
                  </button>
                {/each}
              </div>
            {/if}
            <div class="panel-list">
              {#each filteredSaved as q (q.id)}
                <div class="panel-item">
                  <button
                    class="panel-item__body"
                    onclick={() => importSQL(q.sql, q.name, "saved")}
                    title="Load into editor"
                  >
                    <span class="panel-item__name-row">
                      <span class="panel-item__name">{q.name}</span>
                      <span class="visibility-badge {q.is_public ? 'visibility-badge--public' : ''}">
                        {q.is_public ? "Public" : "Private"}
                      </span>
                    </span>
                    {#if q.description}
                      <span class="panel-item__desc">{q.description}</span>
                    {/if}
                    {#if q.tags && q.tags.length > 0}
                      <span class="panel-item__tags">
                        {#each q.tags as tag (tag)}
                          <span class="tag-chip tag-chip--readonly">{tag}</span>
                        {/each}
                      </span>
                    {/if}
                    <span class="panel-item__sql">{truncateSQL(q.sql, 60)}</span>
                    <span class="panel-item__date">{fmtDate(q.created_at)}</span>
                  </button>
                  <button
                    class="panel-item__del"
                    aria-label="Delete saved query"
                    disabled={deletingSaved === q.id}
                    onclick={() => deleteSaved(q.id)}
                  >
                    {#if deletingSaved === q.id}
                      <span class="spin-xs"></span>
                    {:else}
                      <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
                        <path d="M2 3.5h8l-.7 6a.8.8 0 0 1-.8.7H3.5a.8.8 0 0 1-.8-.7L2 3.5z" stroke="currentColor" stroke-width="1"/>
                        <path d="M1 3.5h10M4.5 3.5V2.5h3v1" stroke="currentColor" stroke-width="1" stroke-linecap="round"/>
                      </svg>
                    {/if}
                  </button>
                </div>
              {/each}
            </div>
          {/if}
        </div>
      </aside>
    {/if}

    <!-- ── HISTORY PANEL ── -->
    {#if historyPanel}
      <aside class="side-panel" aria-label="Query history">
        <div class="side-panel__head">
          <h2 class="side-panel__title">
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
              <circle cx="7" cy="7" r="5.5" stroke="currentColor" stroke-width="1.2"/>
              <path d="M7 4v3.5L9 9" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/>
            </svg>
            Query history
          </h2>
          <div class="side-panel__head-actions">
            {#if historyItems.length > 0}
              {#if confirmClearHistory}
                <button class="btn-danger-xs" onclick={clearHistory} disabled={clearingHistory}>
                  {clearingHistory ? "…" : "Clear all"}
                </button>
                <button class="btn-ghost-xs" onclick={() => (confirmClearHistory = false)}>Cancel</button>
              {:else}
                <button class="btn-ghost-xs" onclick={() => (confirmClearHistory = true)}>Clear</button>
              {/if}
            {/if}
            <button class="side-panel__close" aria-label="Close" onclick={() => (historyPanel = false)}>
              <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
                <path d="M2 2l10 10M12 2L2 12" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>
              </svg>
            </button>
          </div>
        </div>

        <div class="side-panel__body">
          {#if loadingHistory}
            <div class="panel-loading">
              {#each { length: 5 } as _, i (i)}
                <div class="panel-skel">
                  <div class="skel" style="width: 85%; height: 11px; border-radius: 4px;"></div>
                  <div class="skel" style="width: 40%; height: 10px; border-radius: 4px; margin-top: 5px;"></div>
                </div>
              {/each}
            </div>
          {:else if historyItems.length === 0}
            <div class="panel-empty">
              <svg width="28" height="28" viewBox="0 0 28 28" fill="none">
                <circle cx="14" cy="14" r="10" stroke="var(--border-strong)" stroke-width="1.3"/>
                <path d="M14 9v5.5l3 2.5" stroke="var(--border-strong)" stroke-width="1.3" stroke-linecap="round"/>
              </svg>
              <p>No history yet.</p>
              <p class="panel-empty__sub">Run a query and it'll show up here.</p>
            </div>
          {:else}
            <div class="panel-list">
              {#each historyItems as h (h.id)}
                <button
                  class="panel-item panel-item--history"
                  onclick={() => importSQL(h.sql, truncateSQL(h.sql, 30), "history")}
                  title="Load into editor"
                >
                  <span class="panel-item__sql">{truncateSQL(h.sql, 70)}</span>
                  <div class="history-meta">
                    <span class="history-meta__date">{fmtDate(h.executed_at)}</span>
                    {#if h.duration_ms != null}
                      <span class="history-meta__dur">{fmtMs(h.duration_ms)}</span>
                    {/if}
                    {#if h.row_count != null}
                      <span class="history-meta__rows">{h.row_count} rows</span>
                    {/if}
                    {#if h.error}
                      <span class="history-meta__err">Error</span>
                    {/if}
                  </div>
                </button>
              {/each}
              {#if historyHasMore}
                <button
                  class="btn-ghost-xs history-load-more"
                  onclick={loadMoreHistory}
                  disabled={loadingMoreHistory}
                >
                  {loadingMoreHistory ? "Loading…" : "Load more"}
                </button>
              {/if}
            </div>
          {/if}
        </div>
      </aside>
    {/if}

    <!-- ── AI PANEL ── -->
    {#if aiPanelOpen}
      <aside class="side-panel side-panel--ai" aria-label="AI assistant">
        <div class="side-panel__head">
          <h2 class="side-panel__title">
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
              <path d="M7 1.5l1.2 2.3 2.6.4-1.9 1.8.5 2.5L7 7.3 4.6 8.5l.5-2.5L3.2 4.2l2.6-.4L7 1.5z" fill="currentColor"/>
            </svg>
            AI assistant
          </h2>
          <button class="side-panel__close" aria-label="Close" onclick={() => (aiPanelOpen = false)}>
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
              <path d="M2 2l10 10M12 2L2 12" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>
            </svg>
          </button>
        </div>

        <div class="ai-panel-tabs">
          <button
            class="ai-panel-tab {aiPanelTab === 'ask' ? 'ai-panel-tab--active' : ''}"
            onclick={() => (aiPanelTab = "ask")}
          >
            Ask → SQL
          </button>
          <button
            class="ai-panel-tab {aiPanelTab === 'schema' ? 'ai-panel-tab--active' : ''}"
            onclick={() => { aiPanelTab = "schema"; loadAiSchemas(); }}
          >
            Ask about schema
          </button>
        </div>

        {#if !aiAssistantAvailable}
          <div class="ai-panel-banner ai-panel-banner--error">
            AI is temporarily unavailable. Check back soon.
          </div>
        {/if}

        <div class="side-panel__body ai-panel-body">
          {#if aiPanelTab === "ask"}
            <!-- Ask → SQL: streams straight into the editor. AI never runs it. -->
            <p class="ai-panel-hint">
              Describe what you want — the generated SQL lands in the editor above.
              Review it, then hit Run yourself.
            </p>
            <textarea
              bind:value={aiPrompt}
              disabled={aiAsking || !aiAssistantAvailable}
              placeholder="e.g. Top 10 customers by revenue this quarter"
              class="ai-prompt-input"
              rows={3}
              onkeydown={(e) => {
                if ((e.metaKey || e.ctrlKey) && e.key === "Enter") { e.preventDefault(); aiAsk(); }
              }}
            ></textarea>

            <label class="ai-thinking-check" title={aiThinking ? "Deep reasoning uses 3× quota" : "Enable deep reasoning (3× quota)"}>
              <input
                type="checkbox"
                bind:checked={aiThinking}
                onchange={() => {
                  if (aiThinking && !aiThinkingWarned) {
                    toast.info("Deep reasoning uses 3× your daily quota.", "Think before you toggle!");
                    aiThinkingWarned = true;
                  }
                }}
              />
              Deep reasoning {#if aiThinking}<span class="ai-think-badge">3× quota</span>{/if}
            </label>

            <div class="ai-panel-actions">
              {#if aiAsking}
                <button class="btn btn-danger-ghost btn-sm" onclick={cancelAiAsk}>Stop</button>
              {:else}
                <button
                  class="btn btn-ai btn-sm"
                  onclick={aiAsk}
                  disabled={!aiPrompt.trim() || !aiAssistantAvailable || aiUnavailable || (aiQuota ? aiQuota.remaining <= 0 && !aiQuota.unlimited : false)}
                >
                  Ask
                  <span class="kbd">⌘↵</span>
                </button>
              {/if}
            </div>

            {#if aiAskError}
              <div class="ai-panel-error">{aiAskError}</div>
            {/if}

            <!--
              Save-as-migration entry point for AI-generated SQL (surface
              map § 4.5 "AI SQL", task 29). Only exposed while the editor
              still holds the unmodified AI stream output — the moment the
              user hand-edits, the SQL is no longer "AI SQL" and
              `generated_by: "ai"` would misclassify the source.
            -->
            {#if aiGeneratedSqlAvailable && !aiAsking}
              <div class="ai-panel-accept">
                <p class="ai-panel-accept__hint">
                  Turn this AI-generated SQL into a reviewable migration.
                </p>
                <button
                  type="button"
                  class="btn btn-ai btn-sm"
                  onclick={openAcceptAsMigration}
                >
                  Accept as migration
                </button>
              </div>
            {/if}

            {#if aiQuota && !aiQuota.unlimited}
              <div class="ai-quota-inline">
                <div class="ai-quota-bar">
                  <div
                    class="ai-quota-bar__fill {aiQuotaPct >= 90 ? 'ai-quota-bar__fill--critical' : aiQuotaPct >= 70 ? 'ai-quota-bar__fill--warn' : ''}"
                    style="width: {aiQuotaPct}%"
                  ></div>
                </div>
                <span class="ai-quota-text">
                  {aiQuota.remaining} / {aiQuota.daily_limit} left today
                </span>
                <button type="button" class="ai-quota-link" onclick={() => (aiQuotaModalOpen = true)}>View quota</button>
              </div>
            {/if}

          {:else}
            <!-- Ask about schema: read-only Q&A, never touches `sql`, never runs. -->
            <p class="ai-panel-hint">
              Pick a schema, ask a question about it. AI answers in place — nothing runs.
            </p>

            <div class="field">
              <label class="field__label" for="ai-schema-select">Schema</label>
              {#if aiSchemasLoading}
                <div class="ai-schema-loading">Loading schemas…</div>
              {:else}
                <select id="ai-schema-select" class="limit-select ai-schema-select" bind:value={aiSelectedSchema}>
                  {#each aiSchemas as s (s)}
                    <option value={s}>{s}</option>
                  {/each}
                </select>
              {/if}
            </div>

            <textarea
              bind:value={aiSchemaQuestion}
              disabled={aiSchemaAsking || !aiAssistantAvailable || !aiSelectedSchema}
              placeholder="e.g. What tables reference the orders table, and how?"
              class="ai-prompt-input"
              rows={3}
              onkeydown={(e) => {
                if ((e.metaKey || e.ctrlKey) && e.key === "Enter") { e.preventDefault(); aiAskSchema(); }
              }}
            ></textarea>

            <div class="ai-panel-actions">
              {#if aiSchemaAsking}
                <button class="btn btn-danger-ghost btn-sm" onclick={cancelAiAskSchema}>Stop</button>
              {:else}
                <button
                  class="btn btn-ai btn-sm"
                  onclick={aiAskSchema}
                  disabled={!aiSchemaQuestion.trim() || !aiSelectedSchema || !aiAssistantAvailable || aiUnavailable}
                >
                  Ask about schema
                  <span class="kbd">⌘↵</span>
                </button>
              {/if}
            </div>

            {#if aiSchemaError}
              <div class="ai-panel-error">{aiSchemaError}</div>
            {/if}

            {#if aiSchemaAnswer}
              <div class="ai-schema-answer">
                <MarkdownRenderer source={aiSchemaAnswer} />
              </div>
            {/if}
          {/if}
        </div>
      </aside>
    {/if}

  </div>

  <!-- ── STATUS BAR ── -->
  <div class="qp__statusbar">
    <div class="status-left">
      {#if conn}
        <span class="status-chip">
          <span class="status-dot {conn.status === 'active' ? 'status-dot--on' : 'status-dot--off'}"></span>
          {conn.database}
        </span>
        <span class="status-sep">/</span>
        <span class="status-chip">{conn.host}:{conn.port}</span>
      {/if}
      {#if isReadOnly}
        <span class="status-chip status-chip--warn">
          <svg width="10" height="10" viewBox="0 0 10 10" fill="none">
            <rect x="1" y="4.5" width="8" height="5" rx="1" stroke="currentColor" stroke-width="0.9"/>
            <path d="M3 4.5v-1a2 2 0 0 1 4 0v1" stroke="currentColor" stroke-width="0.9" stroke-linecap="round"/>
          </svg>
          Read-only
        </span>
      {/if}
    </div>
    <div class="status-right">
      <span class="status-chip">
        {sql.split("\n").length} lines
      </span>
      <span class="status-chip">
        {sql.length} chars
      </span>
    </div>
  </div>

</div>

<style>
  /* ── Page shell ── */
  .qp {
    display: flex;
    flex-direction: column;
    /* % height, not a viewport unit — .qp isn't guaranteed to start at the
       top of the viewport (workspace sidebar chrome, mobile topbar), so a
       hardcoded 100dvh can push its bottom edge past the real fold. Sized
       against whatever .ws-content actually hands it instead. */
    height: 100%;
    min-height: 0;
    flex: 1;
    overflow: hidden;
    background: var(--bg);
    font-family: var(--font-sans);
  }

  /* ── Top bar ── */
  .qp__topbar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem;
    padding: 0.5rem 1rem;
    background: var(--surface);
    border-bottom: 1px solid var(--border);
    flex-shrink: 0;
    flex-wrap: wrap;
    min-height: 48px;
  }

  .qp__topbar-left,
  .qp__topbar-right {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    flex-wrap: wrap;
  }

  /* Mode tabs */
  .mode-tabs {
    display: flex;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    padding: 2px;
    gap: 2px;
  }

  .mode-tab {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 4px 10px;
    font-size: 0.75rem;
    font-weight: 500;
    color: var(--text-muted);
    background: none;
    border: none;
    border-radius: var(--radius-sm);
    cursor: pointer;
    font-family: var(--font-sans);
    transition: all 0.15s;
    white-space: nowrap;
  }

  .mode-tab:hover { color: var(--text-primary); }

  .mode-tab--active {
    background: var(--surface);
    color: var(--text-primary);
    box-shadow: 0 1px 3px rgba(0,0,0,0.08);
    font-weight: 600;
  }

  /* Explain opts */
  .explain-opts {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    padding: 4px 10px;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
  }

  .check-label {
    display: flex;
    align-items: center;
    gap: 5px;
    font-size: 0.75rem;
    font-family: var(--font-mono);
    color: var(--text-secondary);
    cursor: pointer;
    user-select: none;
  }

  .check-label input { accent-color: var(--brand); }

  .explain-warn {
    font-size: 0.6875rem;
    color: var(--warning);
    border-left: 1px solid var(--border);
    padding-left: 0.625rem;
  }

  .explain-warn--hard {
    border-left-color: var(--warning-border);
    background: var(--warning-subtle);
    border: 1px solid var(--warning-border);
    border-radius: var(--radius-sm);
    padding: 3px 8px;
  }

  /* Explain opts toggle button */
  .explain-opts-toggle {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 3px 8px;
    font-size: 0.75rem;
    font-weight: 500;
    font-family: var(--font-sans);
    color: var(--text-muted);
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    cursor: pointer;
    transition: all 0.15s;
  }

  .explain-opts-toggle:hover { color: var(--text-primary); border-color: var(--border-strong); }

  .explain-opts-toggle--active {
    background: var(--brand-subtle);
    color: var(--brand);
    border-color: var(--brand-border);
    font-weight: 600;
  }

  /* Limit row */
  .limit-row {
    display: flex;
    align-items: center;
    gap: 5px;
  }

  .limit-label {
    font-size: 0.75rem;
    color: var(--text-muted);
    white-space: nowrap;
  }

  .limit-select {
    padding: 3px 6px;
    font-size: 0.75rem;
    font-family: var(--font-mono);
    color: var(--text-primary);
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    outline: none;
    cursor: pointer;
  }

  /* Running indicator */
  .running-indicator {
    display: flex;
    align-items: center;
    gap: 7px;
    font-size: 0.75rem;
    color: var(--text-muted);
    animation: fade-in 0.2s ease both;
  }

  .run-dot {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: var(--brand);
    animation: pulse-dot 1.2s ease-in-out infinite;
  }

  @keyframes pulse-dot {
    0%, 100% { opacity: 1; transform: scale(1); }
    50% { opacity: 0.5; transform: scale(0.8); }
  }

  /* Timeout badge */
  .timeout-badge {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    font-size: 0.6875rem;
    color: var(--text-muted);
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    padding: 2px 7px;
    border-radius: 999px;
    white-space: nowrap;
  }

  /* Panel toggles */
  .panel-toggle {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 4px 10px;
    font-size: 0.75rem;
    font-weight: 500;
    color: var(--text-muted);
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    cursor: pointer;
    font-family: var(--font-sans);
    transition: all 0.15s;
    white-space: nowrap;
  }

  .panel-toggle:hover { color: var(--text-primary); border-color: var(--border-strong); }

  .panel-toggle--active {
    background: var(--brand-subtle);
    color: var(--brand);
    border-color: var(--brand-border);
    font-weight: 600;
  }

  /* Quick-name input (topbar save field) */
  .quick-name-input {
    padding: 4px 8px;
    font-size: 0.75rem;
    font-family: var(--font-sans);
    color: var(--text-primary);
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    outline: none;
    width: 140px;
    transition: border-color 0.15s;
  }

  .quick-name-input::placeholder { color: var(--text-muted); }
  .quick-name-input:focus { border-color: var(--brand); }

  /* Buttons */
  .btn {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 5px 12px;
    font-family: var(--font-sans);
    font-size: 0.8125rem;
    font-weight: 500;
    border-radius: var(--radius-md);
    border: 1px solid transparent;
    cursor: pointer;
    transition: all 0.15s;
    white-space: nowrap;
    text-decoration: none;
  }

  .btn:disabled { opacity: 0.5; cursor: not-allowed; }

  .btn-sm { font-size: 0.75rem; padding: 4px 10px; }

  .btn-primary {
    background: var(--brand);
    color: #fff;
    border-color: var(--brand);
  }
  .btn-primary:hover:not(:disabled) { background: var(--brand-hover); }

  .btn-secondary {
    background: var(--surface);
    color: var(--text-secondary);
    border-color: var(--border);
  }
  .btn-secondary:hover:not(:disabled) { border-color: var(--border-strong); color: var(--text-primary); }

  .btn-ghost-sm {
    padding: 4px 10px;
    background: none;
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    font-size: 0.75rem;
    color: var(--text-secondary);
    cursor: pointer;
    font-family: var(--font-sans);
  }

  .btn-danger {
    background: var(--error-subtle);
    color: var(--error);
    border-color: var(--error-border);
  }
  .btn-danger:hover { background: color-mix(in oklab, var(--error) 15%, transparent); }

  .btn-danger-xs {
    padding: 3px 8px;
    background: var(--error);
    color: #fff;
    border: none;
    border-radius: var(--radius-xs);
    font-size: 0.6875rem;
    font-weight: 600;
    cursor: pointer;
    font-family: var(--font-sans);
  }

  .btn-ghost-xs {
    padding: 3px 8px;
    background: none;
    border: 1px solid var(--border);
    border-radius: var(--radius-xs);
    font-size: 0.6875rem;
    color: var(--text-muted);
    cursor: pointer;
    font-family: var(--font-sans);
  }

  .btn-danger-ghost {
    background: none;
    color: var(--text-muted);
    border: 1px solid var(--border);
  }
  .btn-danger-ghost:hover { color: var(--error); border-color: var(--error-border); }

  .btn-run {
    background: var(--brand);
    color: #fff;
    border-color: var(--brand);
    font-weight: 600;
    box-shadow: 0 2px 8px color-mix(in oklab, var(--brand) 30%, transparent);
  }
  .btn-run:hover:not(:disabled) { background: var(--brand-hover); }

  .btn-ai {
    background: var(--info-subtle);
    color: var(--info);
    border-color: var(--info-border);
    font-weight: 600;
  }
  .btn-ai:hover:not(:disabled) { background: color-mix(in oklab, var(--info) 15%, transparent); }

  .ai-thinking-toggle {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: 0.75rem;
    color: var(--text-secondary);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    padding: 4px 8px;
    background: var(--surface);
  }

  .ai-thinking-toggle input { accent-color: var(--info); }

  .kbd {
    font-size: 0.5625rem;
    background: rgba(255,255,255,0.2);
    padding: 1px 4px;
    border-radius: 3px;
    font-family: var(--font-mono);
    letter-spacing: 0.02em;
  }

  /* ── Body ── */
  .qp__body {
    display: flex;
    position: relative;
    flex: 1;
    min-height: 0;
    overflow: hidden;
  }

  /* ── Editor area ── */
  .qp__editor-area {
    display: flex;
    flex-direction: column;
    flex: 1;
    min-width: 0;
    min-height: 0;
    overflow: hidden;
  }

  /* Editor */
  .editor-wrap {
    display: flex;
    flex: 0 0 220px;
    min-height: 160px;
    max-height: 320px;
    border-bottom: 1px solid var(--border);
    background: var(--surface);
    overflow: hidden;
    resize: vertical;
  }

  /* ── Result bar ── */
  .result-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 0 0.875rem;
    background: var(--surface);
    border-bottom: 1px solid var(--border);
    flex-shrink: 0;
    min-height: 36px;
    gap: 0.5rem;
    flex-wrap: wrap;
  }

  .result-tabs {
    display: flex;
    gap: 0;
  }

  .result-tab {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 0.4375rem 0.875rem;
    font-size: 0.75rem;
    font-weight: 500;
    color: var(--text-muted);
    background: none;
    border: none;
    border-bottom: 2px solid transparent;
    cursor: pointer;
    font-family: var(--font-sans);
    white-space: nowrap;
    transition: color 0.15s, border-color 0.15s;
  }

  .result-tab:hover { color: var(--text-primary); }
  .result-tab--active { color: var(--brand); border-bottom-color: var(--brand); font-weight: 600; }
  .result-tab--ai.result-tab--active { color: var(--info); border-bottom-color: var(--info); }

  .result-tab__count {
    font-family: var(--font-mono);
    font-size: 0.625rem;
    background: var(--surface-subtle);
    padding: 1px 5px;
    border-radius: 999px;
    color: var(--text-muted);
    border: 1px solid var(--border);
  }

  .result-meta {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    flex-wrap: wrap;
  }

  .meta-chip {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    font-size: 0.6875rem;
    padding: 2px 7px;
    border-radius: 999px;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    color: var(--text-muted);
    white-space: nowrap;
  }

  .meta-chip--warn {
    background: var(--warning-subtle);
    border-color: var(--warning-border);
    color: var(--warning);
  }

  .meta-chip--ok {
    background: var(--success-subtle);
    border-color: var(--success-border);
    color: var(--success);
  }

  .meta-chip--live {
    background: var(--brand-subtle);
    border-color: var(--brand-border);
    color: var(--brand);
  }

  .meta-chip--ai {
    background: var(--info-subtle);
    border-color: var(--info-border);
    color: var(--info);
  }

  .live-dot {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: var(--brand);
    animation: pulse-dot 1s infinite;
  }

  .meta-btn {
    padding: 2px 8px;
    background: none;
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    font-size: 0.6875rem;
    color: var(--text-secondary);
    cursor: pointer;
    font-family: var(--font-sans);
    transition: color 0.12s;
  }
  .meta-btn:hover { color: var(--text-primary); }

  /* ── Result content ── */
  .result-content {
    flex: 1;
    min-height: 0;
    overflow: auto;
  }

  /* Table */
  .result-table-wrap {
    overflow: auto;
    max-height: 100%;
    height: 100%;
  }

  .result-modal-body {
    display: flex;
    flex-direction: column;
    gap: 0.625rem;
    height: 100%;
    min-height: 60vh;
  }

  .result-modal-meta {
    display: flex;
    gap: 0.5rem;
    flex-shrink: 0;
  }

  .result-modal-body .result-table-wrap {
    flex: 1;
    min-height: 0;
    height: auto;
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
  }

  .result-table {
    width: 100%;
    border-collapse: collapse;
    font-family: var(--font-mono);
    font-size: 0.75rem;
  }

  .result-table thead {
    position: sticky;
    top: 0;
    z-index: 2;
    background: var(--surface-subtle);
  }

  .result-table th {
    text-align: left;
    padding: 0.4375rem 0.75rem;
    font-weight: 600;
    font-size: 0.6875rem;
    color: var(--text-secondary);
    border-bottom: 1px solid var(--border);
    white-space: nowrap;
    letter-spacing: 0.03em;
  }

  .row-num-head {
    width: 36px;
    color: var(--text-muted);
    font-weight: 400;
    text-align: right;
    padding-right: 0.375rem;
  }

  .result-table td {
    padding: 0.3125rem 0.75rem;
    border-bottom: 1px solid var(--border);
    color: var(--text-primary);
    white-space: nowrap;
    max-width: 320px;
    overflow: hidden;
    text-overflow: ellipsis;
    vertical-align: middle;
  }

  .result-table tr:last-child td { border-bottom: none; }
  .result-table tbody tr:hover td { background: var(--surface-subtle); }

  .row-num {
    color: var(--text-muted);
    text-align: right;
    padding-right: 0.375rem;
    font-size: 0.625rem;
    user-select: none;
  }

  .null-cell {
    color: var(--text-muted);
    font-style: italic;
  }

  .table-empty {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.5rem;
    padding: 3rem;
    color: var(--text-muted);
    font-size: 0.875rem;
    text-align: center;
  }

  /* JSON */
  .json-wrap {
    padding: 1rem;
    height: 100%;
    overflow: auto;
  }

  .json-block {
    font-family: var(--font-mono);
    font-size: 0.75rem;
    line-height: 1.7;
    color: var(--text-primary);
    margin: 0;
    white-space: pre;
  }

  /* Explain */
  .explain-wrap {
    padding: 1rem;
    height: 100%;
    overflow: auto;
  }

  .explain-plan-text {
    font-family: var(--font-mono);
    font-size: 0.75rem;
    line-height: 1.75;
    color: var(--text-primary);
    margin: 0;
    white-space: pre;
  }

  .explain-ai {
    padding: 1rem;
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
    height: 100%;
    overflow: auto;
  }

  .explain-ai__head {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 0.5rem;
  }

  .explain-ai__text {
    margin: 0;
    font-size: 0.875rem;
    line-height: 1.7;
    color: var(--text-primary);
    max-height: 220px;
    overflow: hidden;
    mask-image: linear-gradient(to bottom, black 72%, transparent 100%);
  }

  .explain-ai__text--expanded {
    max-height: none;
    overflow: visible;
    mask-image: none;
  }

  /* Stream waiting */
  .stream-waiting {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.75rem;
    padding: 3rem;
    color: var(--text-muted);
    font-size: 0.875rem;
  }

  .stream-waiting__pulse {
    width: 32px;
    height: 32px;
    border-radius: 50%;
    border: 2px solid var(--brand);
    animation: stream-pulse 1.5s ease-in-out infinite;
  }

  @keyframes stream-pulse {
    0%, 100% { transform: scale(1); opacity: 0.8; }
    50% { transform: scale(1.3); opacity: 0.3; }
  }

  /* Chart */
  .chart-wrap {
    height: 100%;
    overflow: auto;
    padding: 1rem;
  }

  .chart-status {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 0.75rem;
    padding: 3rem;
    height: 100%;
    color: var(--text-muted);
    font-size: 0.875rem;
    text-align: center;
  }

  .chart-status--error { color: var(--error); }

  .chart-builder {
    display: flex;
    flex-direction: column;
    gap: 1rem;
    height: 100%;
  }

  .chart-controls {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 1rem;
  }

  .chart-type-tabs {
    display: flex;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    padding: 2px;
    gap: 2px;
  }

  .chart-type-tab {
    display: inline-flex;
    align-items: center;
    padding: 4px 10px;
    font-size: 0.75rem;
    font-weight: 500;
    font-family: var(--font-sans);
    color: var(--text-muted);
    background: none;
    border: none;
    border-radius: var(--radius-sm);
    cursor: pointer;
    transition: all 0.15s;
    white-space: nowrap;
  }

  .chart-type-tab:hover { color: var(--text-primary); }

  .chart-type-tab--active {
    background: var(--surface);
    color: var(--text-primary);
    box-shadow: 0 1px 3px rgba(0,0,0,0.08);
    font-weight: 600;
  }

  .chart-axis-field {
    display: flex;
    align-items: center;
    gap: 5px;
  }

  /* Empty result */
  .empty-result {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 1rem;
    padding: 3.5rem 2rem;
    flex: 1;
  }

  .empty-result__hint {
    display: flex;
    align-items: center;
    gap: 0.375rem;
    font-size: 0.875rem;
    color: var(--text-muted);
  }

  .hint-key {
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    border-bottom: 2px solid var(--border-strong);
    padding: 3px 8px;
    border-radius: 5px;
    font-family: var(--font-mono);
    font-size: 0.75rem;
    color: var(--text-secondary);
    font-weight: 500;
  }

  .hint-plus, .hint-text { color: var(--text-muted); font-size: 0.875rem; }

  .empty-result__sub {
    font-size: 0.8125rem;
    color: var(--text-muted);
    text-align: center;
    margin: 0;
    max-width: 36ch;
    line-height: 1.6;
  }

  .empty-result__sub code {
    font-family: var(--font-mono);
    font-size: 0.75rem;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    padding: 1px 5px;
    border-radius: 3px;
    color: var(--text-primary);
  }

  /* Running result */
  .running-result {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.75rem;
    padding: 3.5rem 2rem;
    flex: 1;
    font-size: 0.875rem;
    color: var(--text-secondary);
    text-align: center;
  }

  .running-result p { margin: 0; }
  .running-result__sub { font-size: 0.75rem; color: var(--text-muted); }

  /* Error */
  .result-error {
    display: flex;
    align-items: flex-start;
    gap: 10px;
    padding: 0.875rem 1rem;
    background: color-mix(in oklab, var(--error) 5%, var(--surface));
    border-bottom: 1px solid var(--error-border);
    flex-shrink: 0;
    animation: fade-in 0.2s ease both;
  }

  .result-error__icon { flex-shrink: 0; margin-top: 1px; }

  .result-error__title {
    font-size: 0.8125rem;
    font-weight: 600;
    color: var(--error);
    margin: 0 0 3px;
  }

  .result-error__msg {
    font-family: var(--font-mono);
    font-size: 0.75rem;
    color: var(--text-secondary);
    margin: 0;
    white-space: pre-wrap;
    word-break: break-word;
  }

  /* ── Side panels ──
     Self-contained slide-in overlays: absolutely positioned against
     .qp__body (top:0/bottom:0 pins their height to the viewport slice),
     so their content can never push .qp__body — and therefore the
     page — taller. They float over the editor/results instead of
     sharing row space with it. */
  .side-panel {
    position: absolute;
    top: 0;
    right: 0;
    bottom: 0;
    width: 300px;
    z-index: 20;
    background: var(--surface);
    display: flex;
    flex-direction: column;
    border-left: 1px solid var(--border);
    box-shadow: var(--shadow-xl);
    animation: slide-in-right 0.18s var(--ease-out) both;
    overflow: hidden;
  }

  @keyframes slide-in-right {
    from { opacity: 0; transform: translateX(16px); }
    to { opacity: 1; transform: translateX(0); }
  }

  .side-panel__head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 0.6875rem 0.875rem;
    border-bottom: 1px solid var(--border);
    background: var(--surface-subtle);
    flex-shrink: 0;
  }

  .side-panel__title {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 0.8125rem;
    font-weight: 600;
    color: var(--text-primary);
    margin: 0;
  }

  .side-panel__head-actions {
    display: flex;
    align-items: center;
    gap: 5px;
  }

  .side-panel__close {
    width: 24px;
    height: 24px;
    border-radius: 4px;
    background: none;
    border: none;
    cursor: pointer;
    color: var(--text-muted);
    display: flex;
    align-items: center;
    justify-content: center;
    transition: color 0.12s, background 0.12s;
  }
  .side-panel__close:hover { color: var(--text-primary); background: var(--surface); }

  .side-panel__body {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
  }

  /* ── AI panel ── */
  .panel-toggle--ai.panel-toggle--active {
    background: var(--info-subtle);
    color: var(--info);
    border-color: var(--info-border);
  }

  .side-panel--ai { width: 340px; }

  .ai-panel-tabs {
    display: flex;
    gap: 2px;
    padding: 0.5rem 0.625rem 0;
    flex-shrink: 0;
  }

  .ai-panel-tab {
    flex: 1;
    padding: 6px 8px;
    font-size: 0.75rem;
    font-weight: 500;
    font-family: var(--font-sans);
    color: var(--text-muted);
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    cursor: pointer;
    transition: all 0.15s;
  }

  .ai-panel-tab:first-child { border-radius: var(--radius-sm) 0 0 var(--radius-sm); border-right: none; }
  .ai-panel-tab:last-child { border-radius: 0 var(--radius-sm) var(--radius-sm) 0; }

  .ai-panel-tab--active {
    background: var(--info-subtle);
    color: var(--info);
    border-color: var(--info-border);
    font-weight: 600;
    z-index: 1;
    position: relative;
  }

  .ai-panel-banner {
    margin: 0.625rem 0.625rem 0;
    padding: 0.5rem 0.625rem;
    font-size: 0.75rem;
    border-radius: var(--radius-sm);
    flex-shrink: 0;
  }

  .ai-panel-banner--error {
    background: var(--error-subtle);
    border: 1px solid var(--error-border);
    color: var(--error);
  }

  .ai-panel-body {
    display: flex;
    flex-direction: column;
    gap: 0.625rem;
    padding: 0.75rem 0.625rem;
  }

  .ai-panel-hint {
    font-size: 0.75rem;
    color: var(--text-muted);
    margin: 0;
    line-height: 1.4;
  }

  .ai-prompt-input {
    padding: 0.5rem 0.625rem;
    font-family: var(--font-sans);
    font-size: 0.8125rem;
    color: var(--text-primary);
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    outline: none;
    resize: vertical;
    min-height: 64px;
    transition: border-color 0.15s;
  }
  .ai-prompt-input:focus { border-color: var(--info-border); }
  .ai-prompt-input::placeholder { color: var(--text-muted); }

  .ai-thinking-check {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 0.75rem;
    color: var(--text-secondary);
    cursor: pointer;
    user-select: none;
  }
  .ai-thinking-check input { accent-color: var(--info); }

  .ai-think-badge {
    font-size: 0.625rem;
    font-weight: 600;
    color: var(--info);
    background: var(--info-subtle);
    border: 1px solid var(--info-border);
    padding: 1px 5px;
    border-radius: 999px;
  }

  .ai-panel-actions {
    display: flex;
    justify-content: flex-end;
  }

  .ai-panel-error {
    font-size: 0.75rem;
    color: var(--error);
    background: var(--error-subtle);
    border: 1px solid var(--error-border);
    border-radius: var(--radius-sm);
    padding: 0.5rem 0.625rem;
  }

  .ai-panel-accept {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    padding: 0.625rem 0.75rem;
    border-top: 1px solid var(--border);
    background: color-mix(in oklab, var(--info) 5%, transparent);
    border-radius: var(--radius-sm);
  }

  .ai-panel-accept__hint {
    margin: 0;
    font-size: 0.75rem;
    color: var(--text-secondary);
    line-height: 1.4;
  }

  .ai-quota-inline {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    padding-top: 0.5rem;
    border-top: 1px solid var(--border);
    flex-wrap: wrap;
  }

  .ai-quota-bar {
    flex: 1;
    min-width: 60px;
    height: 4px;
    border-radius: 999px;
    background: var(--surface-subtle);
    overflow: hidden;
  }

  .ai-quota-bar__fill {
    height: 100%;
    background: var(--info);
    border-radius: 999px;
    transition: width 0.2s;
  }
  .ai-quota-bar__fill--warn { background: var(--warning); }
  .ai-quota-bar__fill--critical { background: var(--error); }

  .ai-quota-text {
    font-size: 0.6875rem;
    color: var(--text-muted);
    white-space: nowrap;
  }

  .ai-quota-link {
    font-size: 0.6875rem;
    font-family: var(--font-sans);
    color: var(--brand);
    text-decoration: none;
    white-space: nowrap;
    background: none;
    border: none;
    padding: 0;
    cursor: pointer;
  }
  .ai-quota-link:hover { text-decoration: underline; }

  .ai-schema-select { width: 100%; }

  .ai-schema-loading {
    font-size: 0.75rem;
    color: var(--text-muted);
    padding: 0.375rem 0;
  }

  .ai-schema-answer {
    font-size: 0.8125rem;
    color: var(--text-primary);
    line-height: 1.5;
    padding-top: 0.5rem;
    border-top: 1px solid var(--border);
  }

  /* Panel items */
  .panel-list {
    display: flex;
    flex-direction: column;
  }

  .history-load-more {
    margin: 0.625rem auto;
  }

  .panel-item {
    display: flex;
    align-items: stretch;
    border-bottom: 1px solid var(--border);
  }

  .panel-item:last-child { border-bottom: none; }

  .panel-item__body {
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding: 0.625rem 0.75rem;
    background: none;
    border: none;
    cursor: pointer;
    text-align: left;
    transition: background 0.12s;
    min-width: 0;
  }

  .panel-item__body:hover { background: var(--surface-subtle); }

  .panel-item--history {
    flex-direction: column;
    gap: 3px;
    padding: 0.625rem 0.75rem;
    background: none;
    border: none;
    cursor: pointer;
    text-align: left;
    width: 100%;
    transition: background 0.12s;
    font-family: inherit;
    border-bottom: 1px solid var(--border);
  }

  .panel-item--history:last-child { border-bottom: none; }
  .panel-item--history:hover { background: var(--surface-subtle); }

  .panel-item__name {
    font-size: 0.8125rem;
    font-weight: 600;
    color: var(--text-primary);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    display: block;
  }

  .panel-item__desc {
    font-size: 0.75rem;
    color: var(--text-muted);
    display: block;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .panel-item__sql {
    font-family: var(--font-mono);
    font-size: 0.6875rem;
    color: var(--text-secondary);
    display: block;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .panel-item__date {
    font-size: 0.625rem;
    color: var(--text-muted);
    display: block;
    margin-top: 2px;
  }

  .panel-item__name-row {
    display: flex;
    align-items: center;
    gap: 0.375rem;
  }
  .panel-item__name-row .panel-item__name { min-width: 0; flex: 1; }

  .visibility-badge {
    flex-shrink: 0;
    font-size: 0.5625rem;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.02em;
    padding: 0.0625rem 0.375rem;
    border-radius: var(--radius-full, 999px);
    color: var(--text-muted);
    background: var(--surface-hover);
  }
  .visibility-badge--public {
    color: var(--brand);
    background: color-mix(in oklab, var(--brand) 12%, transparent);
  }

  .panel-item__tags {
    display: flex;
    flex-wrap: wrap;
    gap: 0.25rem;
    margin: 0.1875rem 0;
  }

  .tag-chip--readonly {
    font-size: 0.625rem;
    padding: 0.0625rem 0.375rem;
  }

  .tag-filter-row {
    display: flex;
    flex-wrap: wrap;
    gap: 0.375rem;
    padding: 0.625rem 0.75rem 0;
  }

  .tag-filter-chip {
    font-size: 0.6875rem;
    padding: 0.1875rem 0.5rem;
    border-radius: var(--radius-full, 999px);
    color: var(--text-secondary);
    background: var(--surface-hover);
    border: 1px solid transparent;
  }
  .tag-filter-chip:hover { border-color: var(--border); }
  .tag-filter-chip--active {
    color: var(--brand);
    background: color-mix(in oklab, var(--brand) 12%, transparent);
    border-color: color-mix(in oklab, var(--brand) 30%, transparent);
  }

  .panel-item__del {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 36px;
    flex-shrink: 0;
    background: none;
    border: none;
    cursor: pointer;
    color: var(--text-muted);
    transition: color 0.12s, background 0.12s;
    border-left: 1px solid var(--border);
  }

  .panel-item__del:hover { color: var(--error); background: var(--error-subtle); }
  .panel-item__del:disabled { opacity: 0.5; cursor: not-allowed; }

  .history-meta {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-wrap: wrap;
  }

  .history-meta__date {
    font-size: 0.625rem;
    color: var(--text-muted);
  }

  .history-meta__dur {
    font-family: var(--font-mono);
    font-size: 0.625rem;
    color: var(--text-secondary);
  }

  .history-meta__rows {
    font-size: 0.625rem;
    color: var(--text-muted);
  }

  .history-meta__err {
    font-size: 0.5625rem;
    font-weight: 600;
    padding: 1px 5px;
    background: var(--error-subtle);
    color: var(--error);
    border: 1px solid var(--error-border);
    border-radius: 3px;
    text-transform: uppercase;
    letter-spacing: 0.04em;
  }

  /* Panel empty/loading */
  .panel-empty {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.5rem;
    padding: 2.5rem 1.25rem;
    text-align: center;
    font-size: 0.8125rem;
    color: var(--text-muted);
  }

  .panel-empty p { margin: 0; }
  .panel-empty__sub { font-size: 0.75rem; color: var(--text-muted); }

  .panel-loading {
    display: flex;
    flex-direction: column;
    gap: 0;
  }

  .panel-skel {
    padding: 0.625rem 0.75rem;
    border-bottom: 1px solid var(--border);
  }

  .skel {
    display: block;
    background: linear-gradient(90deg, var(--surface-subtle) 25%, var(--border) 50%, var(--surface-subtle) 75%);
    background-size: 200% 100%;
    animation: shimmer 1.5s ease-in-out infinite;
  }

  @keyframes shimmer {
    0% { background-position: 200% 0; }
    100% { background-position: -200% 0; }
  }

  /* ── Status bar ── */
  .qp__statusbar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 0 0.875rem;
    height: 26px;
    background: var(--surface-subtle);
    border-top: 1px solid var(--border);
    flex-shrink: 0;
    position: sticky;
    bottom: 0;
    z-index: 1;
  }

  .status-left,
  .status-right {
    display: flex;
    align-items: center;
    gap: 0.375rem;
  }

  .status-chip {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    font-size: 0.625rem;
    color: var(--text-muted);
    font-family: var(--font-mono);
  }

  .status-chip--warn { color: var(--warning); }

  .status-dot {
    width: 5px;
    height: 5px;
    border-radius: 50%;
    background: var(--text-muted);
  }

  .status-dot--on { background: var(--success); }
  .status-dot--off { background: var(--text-muted); }

  .status-sep { color: var(--border-strong); font-size: 0.625rem; }

  /* ── Overlay / dialog ── */
  .overlay {
    position: fixed;
    inset: 0;
    background: rgba(0, 0, 0, 0.45);
    z-index: 500;
    display: flex;
    align-items: center;
    justify-content: center;
    backdrop-filter: blur(2px);
    animation: fade-in 0.15s ease both;
  }

  .dialog {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-xl);
    box-shadow: var(--shadow-xl);
    width: min(480px, calc(100vw - 2rem));
    animation: scale-in 0.15s var(--ease-out) both;
    overflow: hidden;
  }

  .dialog--sm { width: min(400px, calc(100vw - 2rem)); }

  .dialog__head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 1rem 1.25rem;
    border-bottom: 1px solid var(--border);
    background: var(--surface-subtle);
  }

  .dialog__title {
    font-size: 0.9375rem;
    font-weight: 600;
    color: var(--text-primary);
    margin: 0;
  }

  .dialog__body {
    padding: 1.25rem;
    display: flex;
    flex-direction: column;
    gap: 0;
  }

  .dialog__desc {
    font-size: 0.875rem;
    color: var(--text-secondary);
    margin: 0 0 1rem;
    line-height: 1.5;
  }

  .dialog__footer {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 0.5rem;
    padding: 0.875rem 1.25rem;
    border-top: 1px solid var(--border);
    background: var(--surface-subtle);
  }

  .icon-close {
    width: 26px;
    height: 26px;
    background: none;
    border: none;
    cursor: pointer;
    color: var(--text-muted);
    display: flex;
    align-items: center;
    justify-content: center;
    border-radius: 4px;
    transition: color 0.12s;
  }
  .icon-close:hover { color: var(--text-primary); }

  /* Fields */
  .field { display: flex; flex-direction: column; gap: 5px; }

  .field__label {
    font-size: 0.8125rem;
    font-weight: 500;
    color: var(--text-secondary);
  }

  .field__input {
    padding: 0.5rem 0.75rem;
    font-family: var(--font-sans);
    font-size: 0.875rem;
    color: var(--text-primary);
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    outline: none;
    transition: border-color 0.15s;
  }
  .field__input:focus { border-color: var(--brand); }

  .field__textarea {
    padding: 0.5rem 0.75rem;
    font-family: var(--font-sans);
    font-size: 0.875rem;
    color: var(--text-primary);
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    outline: none;
    resize: vertical;
    transition: border-color 0.15s;
  }
  .field__textarea:focus { border-color: var(--brand); }

  .field--row {
    flex-direction: row;
    gap: 1.25rem;
    align-items: center;
  }

  .tag-input-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.375rem;
    padding: 0.375rem 0.5rem;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
  }
  .tag-input-row:focus-within { border-color: var(--brand); }

  .tag-chip {
    display: inline-flex;
    align-items: center;
    gap: 0.25rem;
    padding: 0.125rem 0.5rem;
    font-size: 0.75rem;
    color: var(--text-secondary);
    background: var(--surface-hover);
    border-radius: var(--radius-full, 999px);
  }

  .tag-chip__remove {
    color: var(--text-muted);
    line-height: 1;
    font-size: 0.9375rem;
  }
  .tag-chip__remove:hover { color: var(--error); }

  .tag-input {
    flex: 1;
    min-width: 6rem;
    border: none;
    outline: none;
    background: transparent;
    font-family: var(--font-sans);
    font-size: 0.875rem;
    color: var(--text-primary);
  }

  .visibility-toggle {
    display: inline-flex;
    align-items: center;
    gap: 0.375rem;
    font-size: 0.8125rem;
    color: var(--text-secondary);
    cursor: pointer;
  }

  .sql-preview {
    margin-top: 0.875rem;
    padding: 0.625rem 0.875rem;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    font-family: var(--font-mono);
    font-size: 0.75rem;
    color: var(--text-muted);
    white-space: pre-wrap;
    word-break: break-word;
    max-height: 80px;
    overflow: hidden;
  }

  /* Animations */
  @keyframes fade-in {
    from { opacity: 0; }
    to { opacity: 1; }
  }

  @keyframes scale-in {
    from { opacity: 0; transform: scale(0.96); }
    to { opacity: 1; transform: scale(1); }
  }

  @keyframes spin { to { transform: rotate(360deg); } }
  .spin { animation: spin 1s linear infinite; }

  .spin-xs {
    display: inline-block;
    width: 10px;
    height: 10px;
    border: 1.5px solid var(--border);
    border-top-color: var(--text-muted);
    border-radius: 50%;
    animation: spin 0.7s linear infinite;
  }

  /* ── Responsive ── */
  @media (max-width: 768px) {
    .qp__topbar {
      flex-direction: column;
      align-items: flex-start;
      gap: 0.5rem;
      padding: 0.5rem 0.75rem;
    }

    .qp__topbar-right {
      align-self: flex-end;
    }

    .side-panel {
      position: fixed;
      right: 0;
      top: 0;
      bottom: 0;
      z-index: 200;
      width: min(320px, 90vw);
      box-shadow: var(--shadow-xl);
    }

    .editor-wrap {
      flex: 0 0 180px;
      max-height: 240px;
    }

    .timeout-badge { display: none; }
  }
</style>
