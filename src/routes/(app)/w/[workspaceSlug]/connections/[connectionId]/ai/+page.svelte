<!-- src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/ai/+page.svelte -->
<script lang="ts">
  import { page } from "$app/stores";
  import { onMount, onDestroy } from "svelte";
  import { createCalyphantApi, createSchemaChangeController } from "$lib/api";
  import PendingChangeBanners from "$lib/components/PendingChangeBanners.svelte";
  import SchemaChangeStatePanel from "$lib/components/SchemaChangeStatePanel.svelte";
  import { toast } from "$lib/stores/toast.svelte";
  import {
    addSchemaLifecycleListeners,
    applyLeaseFromLifecycle,
    isApplyLeaseActive,
    lifecycleMatchesConnection,
    removeSchemaLifecycleListeners,
    shouldPollApplyStatusFromLifecycle,
    shouldRefreshSchemaFromLifecycle,
  } from "$lib/utils/schema-lifecycle";
  import { workspaceScopedStatusMessage } from "$lib/utils/workspace-api-errors";
  import type {
    ApplyLeaseState,
    Migration,
    PendingSchemaChange,
    SchemaChangeResult,
  } from "$lib/api";

  const api = createCalyphantApi({ baseUrl: "/api/v1" });
  const conn = $derived($page.data?.connection);
  const connId = $derived($page.data?.connectionId as string);
  const slug = $derived($page.data?.workspaceSlug as string);

  function scopedToast(
    status: number | undefined,
    fallbackTitle: string,
    fallbackMessage?: string
  ) {
    const scoped = workspaceScopedStatusMessage(status);
    if (scoped) toast.error(scoped.title, scoped.message);
    else toast.error(fallbackTitle, fallbackMessage);
  }

  // ── AI status + quota ──
  let aiAvailable = $state(true);
  let quota = $state<{
    tier: string;
    daily_limit: number;
    used_today: number;
    remaining: number;
    unlimited: boolean;
    resets_at: string;
  } | null>(null);
  let quotaLoading = $state(true);

  // ── Schema cache ──
  let schemaCacheReady = $state(true);
  let syncingSchema = $state(false);

  // ── Input ──
  let prompt = $state("");
  let useThinking = $state(false);
  let thinkingWarned = $state(false);

  // ── Output ──
  let streaming = $state(false);
  let generatedSql = $state("");
  let streamError = $state("");
  let abortCtrl: AbortController | null = null;

  // ── History ──
  interface HistoryEntry {
    prompt: string;
    sql: string;
    ts: Date;
    thinking: boolean;
  }
  let history = $state<HistoryEntry[]>([]);

  // ── Copy ──
  let copied = $state(false);

  // ── Explain ──
  let explaining = $state(false);
  let explanation = $state("");
  let explainError = $state("");

  // ── Accept as migration ──
  type AcceptedAiMigration = Partial<Migration & SchemaChangeResult> & Record<string, unknown>;

  let showAcceptMigration = $state(false);
  let acceptingMigration = $state(false);
  let acceptLabel = $state("");
  let acceptDownSql = $state("");
  let acceptAdvisoryExplanation = $state("");
  let acceptedMigration = $state<AcceptedAiMigration | null>(null);
  let acceptError = $state("");
  let pendingChanges = $state<PendingSchemaChange[]>([]);
  let applyStatusState = $state<ApplyLeaseState | null>(null);
  let applyStatusTimer: ReturnType<typeof setInterval> | null = null;
  let pollingApplyStatus = $state(false);
  const connectionApplyLeaseActive = $derived(isApplyLeaseActive(applyStatusState));

  async function loadPendingChanges() {
    if (!connId) return;
    const result = await api.engine.schema.pendingChanges(connId, { schema_name: "public" });
    if (result.ok) pendingChanges = result.data.pending_schema_changes ?? [];
  }

  async function refreshApplyStatus(): Promise<ApplyLeaseState | null> {
    if (!connId || pollingApplyStatus) return applyStatusState;
    pollingApplyStatus = true;
    try {
      const result = await api.engine.migrations.applyStatus(connId);
      if (result.ok) applyStatusState = result.data;
    } finally {
      pollingApplyStatus = false;
    }
    return applyStatusState;
  }

  function startApplyStatusPolling() {
    if (applyStatusTimer) return;
    applyStatusTimer = setInterval(async () => {
      const state = await refreshApplyStatus();
      if (!acceptingMigration && !isApplyLeaseActive(state)) stopApplyStatusPolling();
    }, 1500);
  }

  function stopApplyStatusPolling() {
    if (!applyStatusTimer) return;
    clearInterval(applyStatusTimer);
    applyStatusTimer = null;
  }

  async function ensureApplyLeaseAvailable(): Promise<boolean> {
    const state = await refreshApplyStatus();
    if (!isApplyLeaseActive(state)) return true;
    startApplyStatusPolling();
    toast.warning(
      "Migration apply in progress",
      "Wait for the active apply lease before accepting generated SQL as a migration."
    );
    return false;
  }

  function handleLifecycleEvent(event: Event) {
    if (!lifecycleMatchesConnection(event, connId)) return;
    const lifecycleLease = applyLeaseFromLifecycle(event);
    if (lifecycleLease !== undefined) applyStatusState = lifecycleLease ?? null;
    if (shouldPollApplyStatusFromLifecycle(event) || isApplyLeaseActive(applyStatusState))
      startApplyStatusPolling();
    if (shouldRefreshSchemaFromLifecycle(event)) loadPendingChanges();
  }

  function asRecord(value: unknown): Record<string, unknown> {
    return value && typeof value === "object" && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : {};
  }

  function asText(value: unknown): string | null {
    if (typeof value === "string" && value.length > 0) return value;
    if (typeof value === "number" && Number.isFinite(value)) return String(value);
    return null;
  }

  function resetAcceptedMigration() {
    showAcceptMigration = false;
    acceptingMigration = false;
    acceptError = "";
    acceptedMigration = null;
  }

  function suggestedMigrationLabel(): string {
    const cleaned = prompt.trim().replace(/\s+/g, " ");
    if (!cleaned) return "AI reviewed SQL migration";
    return `AI: ${cleaned.slice(0, 72)}${cleaned.length > 72 ? "…" : ""}`;
  }

  function openAcceptMigration() {
    if (!generatedSql || streaming) return;
    acceptLabel = acceptLabel.trim() || suggestedMigrationLabel();
    acceptAdvisoryExplanation = acceptAdvisoryExplanation || explanation;
    acceptError = "";
    showAcceptMigration = true;
  }

  function acceptedMigrationContract(): Record<string, unknown> | null {
    if (!acceptedMigration) return null;
    const record = asRecord(acceptedMigration);
    return {
      ...record,
      migration_id: record.migration_id ?? record.id,
      migration_version: record.migration_version ?? record.version,
      migration_label: record.migration_label ?? record.label ?? acceptLabel,
      source_domain: record.source_domain ?? "ai",
      source_action: record.source_action ?? "sql_migration",
      sql: record.sql ?? [record.up_sql ?? generatedSql],
      advisory_conflict_explanation:
        (record.advisory_conflict_explanation ?? acceptAdvisoryExplanation) || null,
      advisory_only: record.advisory_only ?? Boolean(acceptAdvisoryExplanation.trim()),
    };
  }

  function acceptedMigrationId(): string | null {
    const record = acceptedMigrationContract();
    return record ? (asText(record.migration_id) ?? asText(record.id)) : null;
  }

  function acceptedMigrationHref(): string {
    const id = acceptedMigrationId();
    return id
      ? `/w/${slug}/connections/${connId}/migrations/${id}`
      : `/w/${slug}/connections/${connId}/migrations`;
  }

  async function acceptAsMigration() {
    if (!generatedSql || acceptingMigration || !(await ensureApplyLeaseAvailable())) return;
    if (!acceptLabel.trim()) {
      acceptError = "Add a migration label before accepting this SQL.";
      return;
    }

    acceptingMigration = true;
    acceptError = "";
    startApplyStatusPolling();

    const result = await api.ai.acceptSqlMigration(connId, {
      label: acceptLabel.trim(),
      migration_label: acceptLabel.trim(),
      sql: generatedSql,
      down_sql: acceptDownSql.trim() || undefined,
      original_prompt: prompt.trim() || undefined,
      advisory_conflict_explanation: acceptAdvisoryExplanation.trim() || undefined,
      ai_explanation: explanation.trim() || undefined,
      apply_mode: "review_required",
    });

    acceptingMigration = false;
    await refreshApplyStatus();

    if (!result.ok) {
      acceptError = result.error.error ?? "Could not register this AI SQL as a migration.";
      scopedToast(result.meta.status, "Migration registration failed", acceptError);
      return;
    }

    const controller = createSchemaChangeController(result.data);
    acceptedMigration = result.data as AcceptedAiMigration;
    showAcceptMigration = false;
    toast.success(
      controller.flags.is_idempotent_replay
        ? "Migration already registered"
        : "Migration registered",
      controller.canonical.migration_version
        ? `Review and apply migration ${controller.canonical.migration_version} from the migration timeline.`
        : "Review and apply the accepted AI SQL from the migration timeline."
    );
  }

  async function loadQuota() {
    quotaLoading = true;
    const [statusR, quotaR] = await Promise.all([api.ai.status(), api.ai.quota()]);
    if (statusR.ok) aiAvailable = statusR.data.available;
    if (quotaR.ok) quota = quotaR.data;
    quotaLoading = false;
  }

  async function syncSchema() {
    syncingSchema = true;
    // Trigger schema refresh via connection refresh endpoint — this warms the cache
    const r = await api.engine.connections.refresh(connId);
    if (r.ok) {
      toast.success("Schema synced", "AI is ready to generate SQL.");
      schemaCacheReady = true;
    } else {
      scopedToast(r.meta.status, "Sync failed", r.error.error ?? "");
    }
    syncingSchema = false;
  }

  async function generate() {
    if (!prompt.trim() || streaming) return;
    if (!aiAvailable) {
      toast.error("AI is not available right now.");
      return;
    }
    if (quota && quota.remaining <= 0 && !quota.unlimited) {
      toast.error("Quota exhausted", `Resets at ${fmtReset(quota.resets_at)}.`);
      return;
    }

    // Cancel any in-flight stream
    abortCtrl?.abort();
    abortCtrl = new AbortController();

    streaming = true;
    generatedSql = "";
    streamError = "";
    explanation = "";
    explainError = "";
    acceptLabel = "";
    acceptDownSql = "";
    acceptAdvisoryExplanation = "";
    resetAcceptedMigration();

    const result = await api.ai.generateSqlStream(
      connId,
      { natural_language: prompt.trim(), use_thinking_model: useThinking },
      {
        signal: abortCtrl.signal,
        onError: (ev) => {
          streamError = ev.error ?? "Stream error";
        },
        onAbort: () => {
          /* user cancelled */
        },
      }
    );

    if (!result.ok) {
      // Pre-stream HTTP error
      const code = result.error.code;
      if (code === "RATE_LIMITED" || result.meta.status === 429) {
        toast.error("Rate limited", "You're sending too fast. Try again shortly.");
      } else if (result.meta.status === 400 && result.error.error?.includes("cache")) {
        schemaCacheReady = false;
        toast.error("Schema not synced", "Click 'Sync schema' first.");
      } else {
        scopedToast(result.meta.status, "AI error", result.error.error ?? "");
      }
      streaming = false;
      return;
    }

    for await (const ev of result.stream) {
      if (ev.type === "chunk") {
        generatedSql += ev.text;
        continue;
      }
      if (ev.type === "done") {
        break;
      }
      if (ev.type === "error") {
        streamError = ev.error;
        break;
      }
    }

    streaming = false;
    abortCtrl = null;

    if (generatedSql && !streamError) {
      history = [
        { prompt: prompt.trim(), sql: generatedSql, ts: new Date(), thinking: useThinking },
        ...history.slice(0, 19),
      ];
      await loadQuota(); // refresh badge
    }
  }

  function cancelStream() {
    abortCtrl?.abort();
    streaming = false;
    abortCtrl = null;
  }

  async function copySQL() {
    if (!generatedSql) return;
    await navigator.clipboard.writeText(generatedSql).catch(() => {});
    copied = true;
    setTimeout(() => (copied = false), 2000);
  }

  async function explainSQL() {
    if (!generatedSql || explaining) return;
    explaining = true;
    explanation = "";
    explainError = "";

    const result = await api.ai.explainStream(
      connId,
      { sql: generatedSql, use_thinking_model: false },
      {
        onError: (ev) => {
          explainError = ev.error ?? "";
        },
      }
    );

    if (!result.ok) {
      explainError = result.error.error ?? "Explain failed.";
      explaining = false;
      return;
    }

    for await (const ev of result.stream) {
      if (ev.type === "chunk") {
        explanation += ev.text;
        continue;
      }
      if (ev.type === "done") {
        break;
      }
      if (ev.type === "error") {
        explainError = ev.error;
        break;
      }
    }
    explaining = false;
  }

  function loadFromHistory(entry: HistoryEntry) {
    prompt = entry.prompt;
    generatedSql = entry.sql;
    useThinking = entry.thinking;
    explanation = "";
    explainError = "";
    streamError = "";
    acceptLabel = "";
    acceptDownSql = "";
    acceptAdvisoryExplanation = "";
    resetAcceptedMigration();
  }

  const quotaPct = $derived(
    quota && !quota.unlimited
      ? Math.round(((quota.daily_limit - quota.remaining) / quota.daily_limit) * 100)
      : 0
  );

  function fmtReset(iso: string) {
    return new Date(iso).toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit" });
  }

  function fmtDate(d: Date) {
    return d.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit" });
  }

  function handleKeydown(e: KeyboardEvent) {
    if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
      e.preventDefault();
      generate();
    }
  }

  onMount(() => {
    loadQuota();
    loadPendingChanges();
    refreshApplyStatus();
    addSchemaLifecycleListeners(handleLifecycleEvent);
  });
  onDestroy(() => {
    abortCtrl?.abort();
    stopApplyStatusPolling();
    removeSchemaLifecycleListeners(handleLifecycleEvent);
  });
</script>

<svelte:head>
  <title>AI Assistant — {conn?.name ?? "Connection"}</title>
</svelte:head>

<div class="ai-page">
  <!-- ── Left: Chat area ── -->
  <div class="ai-main">
    <PendingChangeBanners
      changes={pendingChanges}
      connectionId={connId}
      workspaceSlug={slug}
      title="AI migration pending changes"
      emptyTitle=""
      onrefresh={loadPendingChanges}
    />
    <!-- ── Header ── -->
    <div class="ai-header">
      <div class="ai-header__left">
        <div class="ai-icon">
          <svg width="20" height="20" viewBox="0 0 20 20" fill="none">
            <circle cx="10" cy="10" r="8" stroke="var(--pulse)" stroke-width="1.5" />
            <path
              d="M7 10h6M10 7v6"
              stroke="var(--pulse)"
              stroke-width="1.3"
              stroke-linecap="round"
            />
            <circle cx="10" cy="10" r="2" fill="var(--pulse)" />
          </svg>
        </div>
        <div>
          <h1 class="ai-title">AI SQL Assistant</h1>
          <p class="ai-sub">Describe what you want in plain words — get SQL back instantly.</p>
        </div>
      </div>
      <a href="/w/{slug}/connections/{connId}/ai/quota" class="quota-link">
        <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
          <circle cx="7" cy="7" r="5.5" stroke="currentColor" stroke-width="1.2" />
          <path
            d="M7 4.5v3M7 9.5v.3"
            stroke="currentColor"
            stroke-width="1.3"
            stroke-linecap="round"
          />
        </svg>
        View quota
      </a>
    </div>

    <!-- ── Schema cache warning ── -->
    {#if !schemaCacheReady}
      <div class="cache-banner">
        <div class="cache-banner__icon">
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
            <path
              d="M8 1.5L14.5 13H1.5L8 1.5z"
              stroke="var(--warning)"
              stroke-width="1.3"
              stroke-linejoin="round"
            />
            <path
              d="M8 6v3.5M8 11v.5"
              stroke="var(--warning)"
              stroke-width="1.3"
              stroke-linecap="round"
            />
          </svg>
        </div>
        <div class="cache-banner__body">
          <p class="cache-banner__title">Schema not synced</p>
          <p class="cache-banner__sub">
            AI needs to know your database structure before it can write SQL for it. Sync once and
            you're good to go.
          </p>
        </div>
        <button class="btn-sync" onclick={syncSchema} disabled={syncingSchema}>
          {#if syncingSchema}
            <span class="spinner-xs spinner-xs--dark"></span> Syncing…
          {:else}
            <svg width="13" height="13" viewBox="0 0 13 13" fill="none">
              <path
                d="M11 6.5A4.5 4.5 0 1 1 6.5 2M11 2v3H8"
                stroke="currentColor"
                stroke-width="1.2"
                stroke-linecap="round"
                stroke-linejoin="round"
              />
            </svg>
            Sync schema
          {/if}
        </button>
      </div>
    {/if}

    <!-- ── AI unavailable ── -->
    {#if !aiAvailable && !quotaLoading}
      <div class="unavail-banner">
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
          <circle cx="8" cy="8" r="6.5" stroke="var(--error)" stroke-width="1.3" />
          <path d="M5 8h6" stroke="var(--error)" stroke-width="1.3" stroke-linecap="round" />
        </svg>
        AI is temporarily unavailable. Check back soon.
      </div>
    {/if}

    <!-- ── Prompt input ── -->
    <div class="prompt-area">
      <div class="prompt-field" class:prompt-field--focus={prompt.length > 0}>
        <textarea
          bind:value={prompt}
          onkeydown={handleKeydown}
          disabled={streaming || !aiAvailable}
          placeholder="e.g. Show me the top 10 users by total order value, including their email and sign-up date"
          class="prompt-input"
          rows={3}
        ></textarea>
        <div class="prompt-footer">
          <div class="prompt-options">
            <!-- Thinking toggle -->
            <label
              class="think-toggle"
              title={useThinking
                ? "Deep reasoning uses 3× quota"
                : "Enable deep reasoning (3× quota)"}
            >
              <div class="think-switch" class:think-switch--on={useThinking}>
                <button
                  type="button"
                  class="think-switch__thumb"
                  onclick={() => {
                    useThinking = !useThinking;
                    if (useThinking && !thinkingWarned) {
                      toast.info(
                        "Deep reasoning uses 3× your daily quota.",
                        "Think before you toggle!"
                      );
                      thinkingWarned = true;
                    }
                  }}
                  aria-label="Toggle deep thinking"
                ></button>
              </div>
              <span class="think-label">
                Deep reasoning
                {#if useThinking}
                  <span class="think-badge">3× quota</span>
                {/if}
              </span>
            </label>
          </div>
          <div class="prompt-actions">
            <span class="kbd-hint">
              {#if !streaming}⌘ Enter to generate{/if}
            </span>
            {#if streaming}
              <button class="btn-cancel" onclick={cancelStream}>
                <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
                  <rect x="2" y="2" width="8" height="8" rx="1" fill="currentColor" />
                </svg>
                Stop
              </button>
            {:else}
              <button
                class="btn-generate"
                onclick={generate}
                disabled={!prompt.trim() ||
                  !aiAvailable ||
                  (quota ? quota.remaining <= 0 && !quota.unlimited : false)}
              >
                <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
                  <path
                    d="M2 7h10M7 3l4 4-4 4"
                    stroke="currentColor"
                    stroke-width="1.4"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                  />
                </svg>
                Generate SQL
              </button>
            {/if}
          </div>
        </div>
      </div>

      <!-- Quota bar (inline) -->
      {#if quota && !quota.unlimited}
        <div class="quota-inline">
          <div class="quota-bar-wrap">
            <div class="quota-bar">
              <div
                class="quota-bar__fill {quotaPct >= 90
                  ? 'quota-bar__fill--critical'
                  : quotaPct >= 70
                    ? 'quota-bar__fill--warn'
                    : ''}"
                style="width: {quotaPct}%"
              ></div>
            </div>
          </div>
          <span class="quota-text">
            {quota.remaining} / {quota.daily_limit} requests left today
            {#if quota.remaining <= 5}
              · resets {fmtReset(quota.resets_at)}
            {/if}
          </span>
        </div>
      {/if}
    </div>

    <!-- ── Output area ── -->
    {#if streaming || generatedSql || streamError}
      <div class="output-panel">
        <div class="output-panel__head">
          <div class="output-head-left">
            <span class="output-label">
              {#if streaming}
                <span class="pulse-dot"></span>
                Generating…
              {:else if streamError}
                <svg width="13" height="13" viewBox="0 0 13 13" fill="none">
                  <circle cx="6.5" cy="6.5" r="5.5" stroke="var(--error)" stroke-width="1.1" />
                  <path
                    d="M6.5 4v3M6.5 9v.4"
                    stroke="var(--error)"
                    stroke-width="1.2"
                    stroke-linecap="round"
                  />
                </svg>
                Error
              {:else}
                <svg width="13" height="13" viewBox="0 0 13 13" fill="none">
                  <circle
                    cx="6.5"
                    cy="6.5"
                    r="5.5"
                    fill="var(--success-subtle)"
                    stroke="var(--success)"
                    stroke-width="1.1"
                  />
                  <path
                    d="M4 6.5l2 2 3.5-3.5"
                    stroke="var(--success)"
                    stroke-width="1.2"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                  />
                </svg>
                SQL ready
              {/if}
            </span>
            {#if generatedSql && !streamError}
              <span class="output-lines">{generatedSql.split("\n").length} lines</span>
            {/if}
          </div>
          {#if generatedSql && !streamError}
            <div class="output-actions">
              <button class="copy-btn" onclick={copySQL}>
                {#if copied}
                  <svg width="13" height="13" viewBox="0 0 13 13" fill="none">
                    <path
                      d="M2.5 6.5l3 3 5-5"
                      stroke="var(--success)"
                      stroke-width="1.3"
                      stroke-linecap="round"
                      stroke-linejoin="round"
                    />
                  </svg>
                  Copied!
                {:else}
                  <svg width="13" height="13" viewBox="0 0 13 13" fill="none">
                    <rect
                      x="4.5"
                      y="1.5"
                      width="7"
                      height="8.5"
                      rx="1"
                      stroke="currentColor"
                      stroke-width="1.1"
                    />
                    <path
                      d="M2.5 4H2a1 1 0 0 0-1 1v6.5A1 1 0 0 0 2 12.5h6a1 1 0 0 0 1-1v-.5"
                      stroke="currentColor"
                      stroke-width="1.1"
                    />
                  </svg>
                  Copy SQL
                {/if}
              </button>
              <button class="btn-explain" onclick={explainSQL} disabled={explaining}>
                {#if explaining}
                  <span class="spinner-xs spinner-xs--dark"></span>
                {:else}
                  <svg width="13" height="13" viewBox="0 0 13 13" fill="none">
                    <circle cx="6.5" cy="6.5" r="5.5" stroke="currentColor" stroke-width="1.1" />
                    <path
                      d="M6.5 4v3M6.5 9v.4"
                      stroke="currentColor"
                      stroke-width="1.2"
                      stroke-linecap="round"
                    />
                  </svg>
                {/if}
                {explaining ? "Explaining…" : "Explain"}
              </button>
              <button
                class="btn-accept-migration"
                onclick={openAcceptMigration}
                disabled={streaming || acceptingMigration}
                type="button"
              >
                <svg width="13" height="13" viewBox="0 0 13 13" fill="none">
                  <path
                    d="M2 3.5h9M2 6.5h6M2 9.5h4"
                    stroke="currentColor"
                    stroke-width="1.2"
                    stroke-linecap="round"
                  />
                  <path
                    d="M9.5 8v3M8 9.5h3"
                    stroke="currentColor"
                    stroke-width="1.2"
                    stroke-linecap="round"
                  />
                </svg>
                Accept as migration
              </button>
              <span class="preview-guard-chip">
                <svg width="13" height="13" viewBox="0 0 13 13" fill="none">
                  <circle cx="6.5" cy="6.5" r="5" stroke="currentColor" stroke-width="1.1" />
                  <path
                    d="M6.5 3.8v3.1M6.5 8.7v.4"
                    stroke="currentColor"
                    stroke-width="1.2"
                    stroke-linecap="round"
                  />
                </svg>
                Preview only
              </span>
            </div>
          {/if}
        </div>

        {#if streamError}
          <div class="stream-error">
            <p>{streamError}</p>
          </div>
        {:else}
          <pre class="sql-output {streaming ? 'sql-output--streaming' : ''}"><code
              >{generatedSql}{streaming ? "▌" : ""}</code
            ></pre>
        {/if}

        {#if !streaming && generatedSql && !acceptedMigration && !streamError}
          <div class="preview-only-note">
            <span class="preview-only-note__dot"></span>
            Generated SQL is preview-only. It will not become migration-backed until you accept it.
          </div>
        {/if}

        {#if acceptedMigrationContract()}
          <div class="accepted-migration-panel">
            <div class="accepted-migration-panel__head">
              <div>
                <p class="accepted-migration-panel__eyebrow">Accepted AI SQL</p>
                <h2 class="accepted-migration-panel__title">Migration registered for review</h2>
              </div>
              <a class="accepted-migration-panel__cta" href={acceptedMigrationHref()}>
                Continue review/apply
                <svg width="13" height="13" viewBox="0 0 13 13" fill="none">
                  <path
                    d="M4 2.5h6.5V9M10.5 2.5L3 10"
                    stroke="currentColor"
                    stroke-width="1.2"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                  />
                </svg>
              </a>
            </div>
            <SchemaChangeStatePanel
              response={acceptedMigrationContract()}
              title="AI migration identity and advisory metadata"
              tone="compact"
            />
          </div>
        {/if}

        <!-- ── Explanation ── -->
        {#if explanation || explainError}
          <div class="explain-panel">
            <div class="explain-panel__head">
              <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
                <circle cx="7" cy="7" r="5.5" stroke="var(--info)" stroke-width="1.2" />
                <path
                  d="M7 4.5v3M7 9.5v.3"
                  stroke="var(--info)"
                  stroke-width="1.3"
                  stroke-linecap="round"
                />
              </svg>
              What this SQL does
            </div>
            {#if explainError}
              <p class="explain-error">{explainError}</p>
            {:else}
              <p class="explain-text">{explanation}{explaining ? "▌" : ""}</p>
            {/if}
          </div>
        {/if}
      </div>
    {/if}
  </div>

  <!-- ── Right: History sidebar ── -->
  <aside class="ai-sidebar">
    <div class="sidebar-head">
      <h2 class="sidebar-title">Recent prompts</h2>
      {#if history.length > 0}
        <button class="sidebar-clear" onclick={() => (history = [])}>Clear</button>
      {/if}
    </div>

    {#if history.length === 0}
      <div class="sidebar-empty">
        <div class="sidebar-empty__icon">
          <svg width="32" height="32" viewBox="0 0 32 32" fill="none">
            <circle cx="16" cy="16" r="13" stroke="var(--border-strong)" stroke-width="1.4" />
            <path
              d="M11 16.5l3.5 3.5 6.5-7"
              stroke="var(--border-strong)"
              stroke-width="1.4"
              stroke-linecap="round"
              stroke-linejoin="round"
            />
          </svg>
        </div>
        <p>Your recent SQL generations will appear here.</p>
      </div>
    {:else}
      <div class="history-list">
        {#each history as entry, i (i)}
          <button class="history-item" onclick={() => loadFromHistory(entry)}>
            <div class="history-item__top">
              <span class="history-time">{fmtDate(entry.ts)}</span>
              {#if entry.thinking}
                <span class="history-think">⚡ deep</span>
              {/if}
            </div>
            <p class="history-prompt">
              {entry.prompt.slice(0, 80)}{entry.prompt.length > 80 ? "…" : ""}
            </p>
            <code class="history-sql"
              >{entry.sql.split("\n")[0].slice(0, 50)}{entry.sql.split("\n")[0].length > 50
                ? "…"
                : ""}</code
            >
          </button>
        {/each}
      </div>
    {/if}

    <!-- ── Tips ── -->
    <div class="tips-box">
      <h3 class="tips-title">Tips for better SQL</h3>
      <ul class="tips-list">
        <li>Mention exact table or column names if you know them</li>
        <li>Say "last 30 days" or "since 2025" for time filters</li>
        <li>Ask for JOINs, GROUP BY, or window functions explicitly</li>
        <li>Add "as a CTE" or "as a view" to shape the output</li>
      </ul>
    </div>
  </aside>
</div>

{#if showAcceptMigration}
  <div
    class="modal-backdrop"
    role="presentation"
    onclick={(e) => e.currentTarget === e.target && (showAcceptMigration = false)}
  >
    <div class="accept-modal" role="dialog" aria-modal="true" aria-labelledby="accept-title">
      <div class="accept-modal__head">
        <div class="accept-modal__icon">
          <svg width="22" height="22" viewBox="0 0 22 22" fill="none">
            <path
              d="M4 5.5h14M4 10.5h9M4 15.5h6"
              stroke="currentColor"
              stroke-width="1.4"
              stroke-linecap="round"
            />
            <path
              d="M15.5 13v5M13 15.5h5"
              stroke="currentColor"
              stroke-width="1.4"
              stroke-linecap="round"
            />
          </svg>
        </div>
        <div>
          <p class="accept-modal__eyebrow">Preview → migration</p>
          <h2 id="accept-title" class="accept-modal__title">Accept generated SQL as a migration</h2>
          <p class="accept-modal__sub">
            This registers a migration record only. Continue review and apply from the migration
            timeline.
          </p>
        </div>
      </div>

      <div class="accept-form-grid">
        <label class="accept-field">
          <span>Migration label <strong>required</strong></span>
          <input bind:value={acceptLabel} placeholder="AI reviewed add customer status" />
        </label>

        <label class="accept-field accept-field--wide">
          <span>Optional down SQL</span>
          <textarea
            bind:value={acceptDownSql}
            rows="4"
            placeholder="ALTER TABLE public.customers DROP COLUMN status;"
          ></textarea>
        </label>

        <label class="accept-field accept-field--wide">
          <span>Advisory explanation</span>
          <textarea
            bind:value={acceptAdvisoryExplanation}
            rows="3"
            placeholder="Why this SQL is safe or what conflicts the reviewer should consider. Advisory only; backend conflict checks still decide review state."
          ></textarea>
        </label>
      </div>

      <details class="accept-sql-preview">
        <summary>Generated SQL preview <span>{generatedSql.split("\n").length} lines</span></summary
        >
        <pre><code>{generatedSql}</code></pre>
      </details>

      {#if acceptError}
        <p class="accept-error">{acceptError}</p>
      {/if}

      <div class="accept-modal__actions">
        <button
          class="btn-accept-cancel"
          onclick={() => (showAcceptMigration = false)}
          type="button"
        >
          Cancel
        </button>
        <button
          class="btn-accept-submit"
          onclick={acceptAsMigration}
          disabled={acceptingMigration || connectionApplyLeaseActive}
          type="button"
        >
          {#if acceptingMigration}
            <span class="spinner-xs spinner-xs--dark"></span> Registering…
          {:else}
            Accept as migration
          {/if}
        </button>
      </div>
    </div>
  </div>
{/if}

<style>
  .ai-page {
    display: grid;
    grid-template-columns: 1fr 280px;
    gap: 0;
    min-height: calc(100dvh - 120px);
    max-width: 1200px;
    margin: 0 auto;
    padding: 1.5rem;
    gap: 1.5rem;
    align-items: start;
  }

  /* ── Header ── */
  .ai-header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 1rem;
    margin-bottom: 1.25rem;
    flex-wrap: wrap;
  }

  .ai-header__left {
    display: flex;
    align-items: center;
    gap: 0.875rem;
  }

  .ai-icon {
    width: 44px;
    height: 44px;
    border-radius: 12px;
    background: var(--pulse-subtle);
    border: 1px solid var(--pulse-border);
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }

  .ai-title {
    font-size: 1.25rem;
    font-weight: 700;
    color: var(--text-primary);
    margin: 0 0 3px;
    letter-spacing: -0.02em;
  }

  .ai-sub {
    font-size: 0.8125rem;
    color: var(--text-muted);
    margin: 0;
  }

  .quota-link {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    font-size: 0.8125rem;
    font-weight: 500;
    color: var(--brand);
    text-decoration: none;
    padding: 5px 10px;
    border-radius: var(--radius-md);
    border: 1px solid var(--brand-border);
    background: var(--brand-subtle);
    transition: background 0.15s;
    flex-shrink: 0;
  }
  .quota-link:hover {
    background: color-mix(in oklab, var(--brand) 14%, transparent);
  }

  /* ── Banners ── */
  .cache-banner {
    display: flex;
    align-items: flex-start;
    gap: 0.875rem;
    padding: 1rem 1.25rem;
    background: color-mix(in oklab, var(--warning) 8%, var(--surface));
    border: 1px solid var(--warning-border);
    border-radius: var(--radius-lg);
    margin-bottom: 1.25rem;
    flex-wrap: wrap;
    animation: slide-down 0.2s ease both;
  }

  @keyframes slide-down {
    from {
      opacity: 0;
      transform: translateY(-6px);
    }
    to {
      opacity: 1;
      transform: translateY(0);
    }
  }

  .cache-banner__icon {
    flex-shrink: 0;
    margin-top: 1px;
  }

  .cache-banner__body {
    flex: 1;
    min-width: 0;
  }

  .cache-banner__title {
    font-size: 0.875rem;
    font-weight: 700;
    color: var(--warning);
    margin: 0 0 3px;
  }

  .cache-banner__sub {
    font-size: 0.8125rem;
    color: var(--text-secondary);
    margin: 0;
    line-height: 1.5;
  }

  .unavail-banner {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 0.75rem 1rem;
    background: var(--error-subtle);
    border: 1px solid var(--error-border);
    border-radius: var(--radius-md);
    font-size: 0.875rem;
    color: var(--text-secondary);
    margin-bottom: 1.25rem;
  }

  .btn-sync {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 0.4375rem 0.875rem;
    background: var(--warning);
    color: #fff;
    border: none;
    border-radius: var(--radius-md);
    font-size: 0.8125rem;
    font-weight: 600;
    cursor: pointer;
    font-family: var(--font-sans);
    transition: opacity 0.15s;
    white-space: nowrap;
    align-self: flex-start;
  }
  .btn-sync:hover:not(:disabled) {
    opacity: 0.88;
  }
  .btn-sync:disabled {
    opacity: 0.6;
    cursor: not-allowed;
  }

  /* ── Prompt area ── */
  .prompt-area {
    margin-bottom: 1.25rem;
  }

  .prompt-field {
    background: var(--surface);
    border: 1.5px solid var(--border);
    border-radius: var(--radius-xl);
    overflow: hidden;
    transition:
      border-color 0.2s,
      box-shadow 0.2s;
  }

  .prompt-field--focus,
  .prompt-field:focus-within {
    border-color: var(--brand);
    box-shadow: 0 0 0 3px var(--brand-subtle);
  }

  .prompt-input {
    width: 100%;
    padding: 1rem 1.25rem;
    font-family: var(--font-sans);
    font-size: 0.9375rem;
    color: var(--text-primary);
    background: transparent;
    border: none;
    outline: none;
    resize: none;
    line-height: 1.6;
  }
  .prompt-input::placeholder {
    color: var(--text-muted);
  }
  .prompt-input:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }

  .prompt-footer {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 0.625rem 1rem;
    border-top: 1px solid var(--border);
    background: var(--surface-subtle);
    gap: 0.75rem;
    flex-wrap: wrap;
  }

  .prompt-options {
    display: flex;
    align-items: center;
    gap: 0.75rem;
  }

  /* ── Thinking toggle ── */
  .think-toggle {
    display: flex;
    align-items: center;
    gap: 8px;
    cursor: pointer;
  }

  .think-switch {
    position: relative;
    width: 36px;
    height: 20px;
    border-radius: 999px;
    background: var(--border-strong);
    border: 1.5px solid var(--border-strong);
    transition:
      background 0.2s,
      border-color 0.2s;
    cursor: pointer;
  }

  .think-switch--on {
    background: var(--pulse);
    border-color: var(--pulse);
  }

  .think-switch__thumb {
    position: absolute;
    top: 1px;
    left: 1px;
    width: 14px;
    height: 14px;
    border-radius: 50%;
    background: #fff;
    border: none;
    cursor: pointer;
    transition: transform 0.2s;
    box-shadow: 0 1px 3px rgba(0, 0, 0, 0.2);
  }

  .think-switch--on .think-switch__thumb {
    transform: translateX(16px);
  }

  .think-label {
    font-size: 0.8125rem;
    font-weight: 500;
    color: var(--text-secondary);
    display: flex;
    align-items: center;
    gap: 5px;
    user-select: none;
  }

  .think-badge {
    font-size: 0.5625rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    padding: 1px 5px;
    border-radius: 3px;
    background: var(--pulse-subtle);
    color: var(--pulse);
    border: 1px solid var(--pulse-border);
  }

  .prompt-actions {
    display: flex;
    align-items: center;
    gap: 0.5rem;
  }

  .kbd-hint {
    font-size: 0.6875rem;
    color: var(--text-muted);
  }

  .btn-generate {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 0.4375rem 1rem;
    background: var(--brand);
    color: #fff;
    border: none;
    border-radius: var(--radius-md);
    font-size: 0.8125rem;
    font-weight: 600;
    cursor: pointer;
    font-family: var(--font-sans);
    transition: background 0.15s;
  }
  .btn-generate:hover:not(:disabled) {
    background: var(--brand-hover);
  }
  .btn-generate:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }

  .btn-cancel {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 0.4375rem 0.875rem;
    background: var(--error-subtle);
    color: var(--error);
    border: 1px solid var(--error-border);
    border-radius: var(--radius-md);
    font-size: 0.8125rem;
    font-weight: 600;
    cursor: pointer;
    font-family: var(--font-sans);
    transition: background 0.15s;
  }
  .btn-cancel:hover {
    background: color-mix(in oklab, var(--error) 14%, transparent);
  }

  /* ── Quota inline ── */
  .quota-inline {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    margin-top: 0.625rem;
  }

  .quota-bar-wrap {
    flex: 1;
    min-width: 0;
  }

  .quota-bar {
    height: 3px;
    background: var(--border);
    border-radius: 999px;
    overflow: hidden;
  }

  .quota-bar__fill {
    height: 100%;
    background: var(--pulse);
    border-radius: 999px;
    transition: width 0.4s ease;
  }
  .quota-bar__fill--warn {
    background: var(--warning);
  }
  .quota-bar__fill--critical {
    background: var(--error);
  }

  .quota-text {
    font-size: 0.75rem;
    color: var(--text-muted);
    white-space: nowrap;
    flex-shrink: 0;
  }

  /* ── Output panel ── */
  .output-panel {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-xl);
    overflow: hidden;
    animation: fade-up 0.2s ease both;
  }

  @keyframes fade-up {
    from {
      opacity: 0;
      transform: translateY(6px);
    }
    to {
      opacity: 1;
      transform: translateY(0);
    }
  }

  .output-panel__head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 0.625rem 1.25rem;
    border-bottom: 1px solid var(--border);
    background: var(--surface-subtle);
    flex-wrap: wrap;
    gap: 0.5rem;
  }

  .output-head-left {
    display: flex;
    align-items: center;
    gap: 0.5rem;
  }

  .output-label {
    display: flex;
    align-items: center;
    gap: 5px;
    font-size: 0.8125rem;
    font-weight: 600;
    color: var(--text-secondary);
  }

  .pulse-dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: var(--pulse);
    animation: pulse-anim 1.2s ease-in-out infinite;
  }

  @keyframes pulse-anim {
    0%,
    100% {
      transform: scale(1);
      opacity: 1;
    }
    50% {
      transform: scale(0.8);
      opacity: 0.6;
    }
  }

  .output-lines {
    font-size: 0.6875rem;
    color: var(--text-muted);
    font-family: var(--font-mono);
  }

  .output-actions {
    display: flex;
    align-items: center;
    gap: 0.375rem;
  }

  .copy-btn {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 3px 10px;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    font-size: 0.75rem;
    font-weight: 500;
    color: var(--text-secondary);
    cursor: pointer;
    font-family: var(--font-sans);
    transition: all 0.12s;
  }
  .copy-btn:hover {
    border-color: var(--border-strong);
    color: var(--text-primary);
  }

  .btn-explain {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 3px 10px;
    background: var(--info-subtle);
    border: 1px solid var(--info-border);
    border-radius: var(--radius-sm);
    font-size: 0.75rem;
    font-weight: 500;
    color: var(--info);
    cursor: pointer;
    font-family: var(--font-sans);
    transition: background 0.12s;
  }
  .btn-explain:hover:not(:disabled) {
    background: color-mix(in oklab, var(--info) 15%, transparent);
  }
  .btn-explain:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }

  .preview-guard-chip {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 3px 10px;
    background: var(--warning-subtle);
    border: 1px solid var(--warning-border);
    border-radius: var(--radius-sm);
    font-size: 0.75rem;
    font-weight: 700;
    color: var(--warning);
    white-space: nowrap;
  }

  .btn-accept-migration {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 3px 10px;
    background: color-mix(in oklab, var(--brand) 10%, var(--surface));
    border: 1px solid var(--brand-border);
    border-radius: var(--radius-sm);
    font-size: 0.75rem;
    font-weight: 700;
    color: var(--brand);
    cursor: pointer;
    font-family: var(--font-sans);
    transition:
      background 0.12s,
      border-color 0.12s,
      transform 0.12s;
  }

  .btn-accept-migration:hover:not(:disabled) {
    background: color-mix(in oklab, var(--brand) 16%, var(--surface));
    border-color: var(--brand);
    transform: translateY(-1px);
  }

  .btn-accept-migration:disabled {
    opacity: 0.55;
    cursor: not-allowed;
  }

  .preview-only-note {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    padding: 0.625rem 1.25rem;
    border-top: 1px solid var(--border);
    background: color-mix(in oklab, var(--warning) 7%, var(--surface));
    color: var(--text-secondary);
    font-size: 0.8125rem;
  }

  .preview-only-note__dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: var(--warning);
    box-shadow: 0 0 0 4px color-mix(in oklab, var(--warning) 15%, transparent);
    flex-shrink: 0;
  }

  .accepted-migration-panel {
    border-top: 1px solid var(--border);
    padding: 1rem 1.25rem;
    background:
      linear-gradient(135deg, color-mix(in oklab, var(--success) 7%, transparent), transparent 42%),
      var(--surface-subtle);
  }

  .accepted-migration-panel__head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 1rem;
    margin-bottom: 0.75rem;
  }

  .accepted-migration-panel__eyebrow {
    margin: 0 0 0.1875rem;
    color: var(--success);
    font-size: 0.625rem;
    font-weight: 800;
    letter-spacing: 0.1em;
    text-transform: uppercase;
  }

  .accepted-migration-panel__title {
    margin: 0;
    color: var(--text-primary);
    font-size: 0.9375rem;
    font-weight: 800;
  }

  .accepted-migration-panel__cta {
    display: inline-flex;
    align-items: center;
    gap: 0.375rem;
    padding: 0.375rem 0.625rem;
    border: 1px solid var(--success-border);
    border-radius: var(--radius-sm);
    background: var(--success-subtle);
    color: var(--success);
    text-decoration: none;
    font-size: 0.75rem;
    font-weight: 800;
    white-space: nowrap;
  }

  .accepted-migration-panel__cta:hover {
    background: color-mix(in oklab, var(--success) 15%, transparent);
  }

  .stream-error {
    padding: 1.25rem 1.5rem;
    background: var(--error-subtle);
  }
  .stream-error p {
    font-size: 0.875rem;
    color: var(--error);
    margin: 0;
    font-family: var(--font-mono);
  }

  .sql-output {
    margin: 0;
    padding: 1.25rem 1.5rem;
    font-family: var(--font-mono);
    font-size: 0.8125rem;
    line-height: 1.7;
    color: var(--text-primary);
    white-space: pre;
    overflow-x: auto;
    max-height: 420px;
    overflow-y: auto;
    background: var(--surface);
    tab-size: 2;
  }

  .sql-output--streaming code::after {
    content: "";
    display: inline-block;
    width: 2px;
    height: 1em;
    background: var(--pulse);
    animation: blink 1s step-end infinite;
    margin-left: 1px;
    vertical-align: text-bottom;
  }

  @keyframes blink {
    0%,
    100% {
      opacity: 1;
    }
    50% {
      opacity: 0;
    }
  }

  /* ── Explain panel ── */
  .explain-panel {
    border-top: 1px solid var(--border);
    background: var(--surface-subtle);
    padding: 1rem 1.5rem;
  }

  .explain-panel__head {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 0.8125rem;
    font-weight: 700;
    color: var(--info);
    margin-bottom: 0.625rem;
  }

  .explain-text {
    font-size: 0.875rem;
    color: var(--text-secondary);
    line-height: 1.7;
    margin: 0;
    white-space: pre-wrap;
  }

  .explain-error {
    font-size: 0.875rem;
    color: var(--error);
    margin: 0;
  }

  /* ── Sidebar ── */
  .ai-sidebar {
    position: sticky;
    top: 1.5rem;
    display: flex;
    flex-direction: column;
    gap: 1rem;
  }

  .sidebar-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }

  .sidebar-title {
    font-size: 0.875rem;
    font-weight: 700;
    color: var(--text-primary);
    margin: 0;
  }

  .sidebar-clear {
    background: none;
    border: none;
    font-size: 0.75rem;
    color: var(--text-muted);
    cursor: pointer;
    padding: 0;
    transition: color 0.15s;
    font-family: var(--font-sans);
  }
  .sidebar-clear:hover {
    color: var(--error);
  }

  .sidebar-empty {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.625rem;
    padding: 2rem 1rem;
    text-align: center;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
  }
  .sidebar-empty__icon {
    opacity: 0.4;
  }
  .sidebar-empty p {
    font-size: 0.8125rem;
    color: var(--text-muted);
    margin: 0;
    line-height: 1.5;
  }

  .history-list {
    display: flex;
    flex-direction: column;
    gap: 0.375rem;
    max-height: 360px;
    overflow-y: auto;
  }

  .history-item {
    width: 100%;
    display: flex;
    flex-direction: column;
    gap: 4px;
    padding: 0.625rem 0.75rem;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    text-align: left;
    cursor: pointer;
    font-family: var(--font-sans);
    transition:
      border-color 0.12s,
      background 0.12s;
  }
  .history-item:hover {
    border-color: var(--brand-border);
    background: var(--brand-subtle);
  }

  .history-item__top {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }

  .history-time {
    font-size: 0.6875rem;
    color: var(--text-muted);
  }

  .history-think {
    font-size: 0.5625rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: var(--pulse);
    background: var(--pulse-subtle);
    border: 1px solid var(--pulse-border);
    padding: 1px 5px;
    border-radius: 3px;
  }

  .history-prompt {
    font-size: 0.8125rem;
    color: var(--text-primary);
    margin: 0;
    line-height: 1.4;
  }

  .history-sql {
    font-family: var(--font-mono);
    font-size: 0.6875rem;
    color: var(--text-muted);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    display: block;
  }

  /* ── Tips ── */
  .tips-box {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    padding: 0.875rem 1rem;
  }

  .tips-title {
    font-size: 0.75rem;
    font-weight: 700;
    color: var(--text-secondary);
    margin: 0 0 0.625rem;
    text-transform: uppercase;
    letter-spacing: 0.06em;
  }

  .tips-list {
    padding: 0 0 0 1rem;
    margin: 0;
    display: flex;
    flex-direction: column;
    gap: 0.375rem;
  }

  .tips-list li {
    font-size: 0.75rem;
    color: var(--text-muted);
    line-height: 1.5;
  }

  /* ── Spinners ── */
  .spinner-xs {
    width: 12px;
    height: 12px;
    border: 1.5px solid rgba(255, 255, 255, 0.3);
    border-top-color: #fff;
    border-radius: 50%;
    animation: spin 0.6s linear infinite;
    flex-shrink: 0;
  }
  .spinner-xs--dark {
    border-color: rgba(0, 0, 0, 0.12);
    border-top-color: var(--text-secondary);
  }
  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }

  /* ── Responsive ── */
  .modal-backdrop {
    position: fixed;
    inset: 0;
    z-index: 60;
    display: grid;
    place-items: center;
    padding: 1.5rem;
    background: color-mix(in oklab, black 48%, transparent);
    backdrop-filter: blur(12px);
  }

  .accept-modal {
    width: min(720px, 100%);
    max-height: min(86dvh, 760px);
    overflow: auto;
    border: 1px solid var(--border-strong);
    border-radius: 18px;
    background:
      radial-gradient(
        circle at top left,
        color-mix(in oklab, var(--brand) 16%, transparent),
        transparent 34%
      ),
      var(--surface);
    box-shadow: 0 24px 80px color-mix(in oklab, black 36%, transparent);
  }

  .accept-modal__head {
    display: flex;
    gap: 0.875rem;
    padding: 1.25rem 1.35rem;
    border-bottom: 1px solid var(--border);
  }

  .accept-modal__icon {
    width: 42px;
    height: 42px;
    display: grid;
    place-items: center;
    border-radius: 14px;
    color: var(--brand);
    background: var(--brand-subtle);
    border: 1px solid var(--brand-border);
    flex-shrink: 0;
  }

  .accept-modal__eyebrow {
    margin: 0 0 0.25rem;
    color: var(--brand);
    font-size: 0.6875rem;
    font-weight: 900;
    letter-spacing: 0.12em;
    text-transform: uppercase;
  }

  .accept-modal__title {
    margin: 0;
    color: var(--text-primary);
    font-size: 1.125rem;
    font-weight: 850;
    letter-spacing: -0.02em;
  }

  .accept-modal__sub {
    margin: 0.375rem 0 0;
    color: var(--text-muted);
    font-size: 0.8125rem;
    line-height: 1.5;
  }

  .accept-form-grid {
    display: grid;
    grid-template-columns: 1fr;
    gap: 0.875rem;
    padding: 1rem 1.35rem;
  }

  .accept-field {
    display: flex;
    flex-direction: column;
    gap: 0.375rem;
  }

  .accept-field span {
    color: var(--text-secondary);
    font-size: 0.75rem;
    font-weight: 800;
  }

  .accept-field strong {
    color: var(--error);
    font-size: 0.6875rem;
    font-weight: 800;
  }

  .accept-field input,
  .accept-field textarea {
    width: 100%;
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    background: var(--surface-subtle);
    color: var(--text-primary);
    font: inherit;
    font-size: 0.8125rem;
    padding: 0.625rem 0.75rem;
    outline: none;
    transition:
      border-color 0.15s,
      box-shadow 0.15s;
  }

  .accept-field textarea,
  .accept-sql-preview pre {
    font-family: var(--font-mono);
    line-height: 1.55;
  }

  .accept-field input:focus,
  .accept-field textarea:focus {
    border-color: var(--brand);
    box-shadow: 0 0 0 3px var(--brand-subtle);
  }

  .accept-sql-preview {
    margin: 0 1.35rem 1rem;
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    background: var(--surface-subtle);
    overflow: hidden;
  }

  .accept-sql-preview summary {
    display: flex;
    justify-content: space-between;
    gap: 1rem;
    padding: 0.625rem 0.75rem;
    cursor: pointer;
    color: var(--text-secondary);
    font-size: 0.75rem;
    font-weight: 800;
  }

  .accept-sql-preview summary span {
    color: var(--text-muted);
    font-family: var(--font-mono);
    font-weight: 600;
  }

  .accept-sql-preview pre {
    margin: 0;
    max-height: 220px;
    overflow: auto;
    border-top: 1px solid var(--border);
    padding: 0.875rem;
    color: var(--text-primary);
    font-size: 0.75rem;
    white-space: pre;
  }

  .accept-error {
    margin: 0 1.35rem 1rem;
    padding: 0.625rem 0.75rem;
    border: 1px solid var(--error-border);
    border-radius: var(--radius-md);
    background: var(--error-subtle);
    color: var(--error);
    font-size: 0.8125rem;
  }

  .accept-modal__actions {
    display: flex;
    justify-content: flex-end;
    gap: 0.625rem;
    padding: 1rem 1.35rem 1.25rem;
    border-top: 1px solid var(--border);
  }

  .btn-accept-cancel,
  .btn-accept-submit {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 0.375rem;
    border-radius: var(--radius-md);
    padding: 0.5625rem 0.875rem;
    font-size: 0.8125rem;
    font-weight: 800;
    font-family: var(--font-sans);
    cursor: pointer;
  }

  .btn-accept-cancel {
    border: 1px solid var(--border);
    background: var(--surface);
    color: var(--text-secondary);
  }

  .btn-accept-submit {
    border: 1px solid var(--brand-border);
    background: var(--brand);
    color: white;
  }

  .btn-accept-submit:disabled {
    opacity: 0.6;
    cursor: not-allowed;
  }

  @media (max-width: 900px) {
    .ai-page {
      grid-template-columns: 1fr;
    }
    .ai-sidebar {
      position: static;
    }
  }

  @media (max-width: 640px) {
    .ai-page {
      padding: 1rem;
      gap: 1rem;
    }
    .prompt-footer {
      flex-direction: column;
      align-items: flex-start;
    }
    .prompt-actions {
      width: 100%;
      justify-content: flex-end;
    }
    .output-actions {
      flex-wrap: wrap;
    }
  }
</style>
