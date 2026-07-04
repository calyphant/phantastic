<!-- src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/migrations/governance/+page.svelte -->
<script lang="ts">
  import { page } from "$app/stores";
  import { onMount } from "svelte";
  import { invalidate } from "$app/navigation";
  import { createCalyphantApi } from "$lib/api";
  import { readAccessToken } from "$lib/utils/auth-cookies";
  import { toast } from "$lib/stores/toast.svelte";
  import { workspaceScopedStatusMessage } from "$lib/utils/workspace-api-errors";
  import type {
    MigrationApplyWindowResponse,
    MigrationApprovalPolicyRiskLevel,
    MigrationForceAuditResponse,
    MigrationGovernancePolicyGetResponse,
    MigrationGovernancePolicyRequest,
  } from "$lib/api";
  import { fmtDate, fmtDateLong, failureMessage, newIdempotencyKey } from "../shared";
  import {
    canManageBaseline,
    baselineErrorMessage,
    classifyRetryBaselineOutcome,
    classifyReonboardBaselineOutcome,
    validateReonboardReason,
  } from "../../shared";

  const api = createCalyphantApi({
    getAccessToken: () => readAccessToken(),
  });

  const conn = $derived($page.data?.connection);
  const slug = $derived($page.data?.workspaceSlug as string);
  const connId = $derived($page.data?.connectionId as string);
  const isReadOnly = $derived(conn?.capabilities?.privileges?.is_read_only === true);
  const isOwner = $derived(conn?.capabilities?.workspace_role === "owner");
  const workspaceRole = $derived($page.data?.workspace?.role as string | undefined);
  const canManageThisBaseline = $derived(canManageBaseline(workspaceRole));

  function scopedToast(status: number | undefined, title: string, msg?: string) {
    const s = workspaceScopedStatusMessage(status);
    if (s) toast.error(s.title, s.message);
    else toast.error(title, msg);
  }

  const RISK_LEVELS: MigrationApprovalPolicyRiskLevel[] = ["safe", "normal", "risky", "destructive", "security_sensitive"];
  const DAYS = [
    { v: 0, label: "Mon" }, { v: 1, label: "Tue" }, { v: 2, label: "Wed" }, { v: 3, label: "Thu" },
    { v: 4, label: "Fri" }, { v: 5, label: "Sat" }, { v: 6, label: "Sun" },
  ];

  type Tab = "policy" | "windows" | "audit" | "baseline";
  let activeTab = $state<Tab>(
    ($page.url.searchParams.get("tab") as Tab | null) === "baseline" ? "baseline" : "policy"
  );

  // ─── Policy ───────────────────────────────────────────────────────────
  let policyLoading = $state(true);
  let policyResp = $state<MigrationGovernancePolicyGetResponse | null>(null);
  let savingPolicy = $state(false);

  // Form-local mirror, only meaningful once policy is loaded
  let minApprovals = $state<Record<string, number>>({});
  let reviewRequired = $state<Set<MigrationApprovalPolicyRiskLevel>>(new Set());
  let backupRequired = $state<Set<MigrationApprovalPolicyRiskLevel>>(new Set());
  let applyWindowRequired = $state<Set<MigrationApprovalPolicyRiskLevel>>(new Set());
  let backupFreshnessMinutes = $state<number | null>(null);
  let selfApprovalAllowed = $state(false);
  let emergencyForceApplyAllowed = $state(false);
  let forceApplyBypassWindows = $state(false);
  let eventRetentionDays = $state<number | null>(null);
  let expectedVersion = $state(0);

  function hydratePolicyForm() {
    const p = policyResp?.effective_policy ?? policyResp?.policy;
    minApprovals = { ...(p?.min_approvals_by_risk ?? {}) };
    reviewRequired = new Set(p?.review_required_risk_levels ?? []);
    backupRequired = new Set(p?.backup_required_risk_levels ?? []);
    applyWindowRequired = new Set(p?.apply_window_required_risk_levels ?? []);
    backupFreshnessMinutes = p?.backup_freshness_minutes ?? null;
    selfApprovalAllowed = p?.self_approval_allowed ?? false;
    emergencyForceApplyAllowed = p?.emergency_force_apply_allowed ?? false;
    forceApplyBypassWindows = p?.force_apply_bypass_apply_windows ?? false;
    eventRetentionDays = p?.event_retention_days ?? null;
    expectedVersion = p?.version ?? 0;
  }

  async function loadPolicy() {
    policyLoading = true;
    try {
      const r = await api.engine.migrations.getGovernancePolicy(connId, { include_effective: true });
      if (r.ok) { policyResp = r.data; hydratePolicyForm(); }
      else scopedToast(r.meta.status, "Couldn't load governance policy", failureMessage(r));
    } catch {
      toast.error("Network error");
    } finally {
      policyLoading = false;
    }
  }

  function toggleSet(set: Set<MigrationApprovalPolicyRiskLevel>, level: MigrationApprovalPolicyRiskLevel) {
    const next = new Set(set);
    if (next.has(level)) next.delete(level);
    else next.add(level);
    return next;
  }

  function toggleDay(set: Set<number>, day: number): Set<number> {
    const next = new Set(set);
    if (next.has(day)) next.delete(day);
    else next.add(day);
    return next;
  }

  async function savePolicy() {
    savingPolicy = true;
    try {
      const body: MigrationGovernancePolicyRequest = {
        idempotency_key: newIdempotencyKey(),
        expected_version: expectedVersion,
        min_approvals_by_risk: minApprovals,
        review_required_risk_levels: [...reviewRequired],
        backup_required_risk_levels: [...backupRequired],
        apply_window_required_risk_levels: [...applyWindowRequired],
        backup_freshness_minutes: backupFreshnessMinutes ?? undefined,
        self_approval_allowed: selfApprovalAllowed,
        emergency_force_apply_allowed: emergencyForceApplyAllowed,
        force_apply_bypass_apply_windows: forceApplyBypassWindows,
        event_retention_days: eventRetentionDays ?? undefined,
      };
      const r = await api.engine.migrations.updateGovernancePolicy(connId, body);
      if (r.ok) {
        toast.success("Governance policy saved");
        policyResp = { ...policyResp!, policy: r.data, effective_policy: r.data };
        hydratePolicyForm();
      } else {
        scopedToast(r.meta.status, "Save failed", failureMessage(r));
      }
    } catch {
      toast.error("Network error");
    } finally {
      savingPolicy = false;
    }
  }

  // ─── Apply windows ──────────────────────────────────────────────────────
  let windowsLoading = $state(true);
  let windows = $state<MigrationApplyWindowResponse[]>([]);
  let showCreateWindow = $state(false);
  let winName = $state("");
  let winTimezone = $state("UTC");
  let winDays = $state<Set<number>>(new Set());
  let winStart = $state("02:00");
  let winEnd = $state("04:00");
  let winRiskLevels = $state<Set<MigrationApprovalPolicyRiskLevel>>(new Set(["destructive"]));
  let savingWindow = $state(false);
  let deleteTarget = $state<MigrationApplyWindowResponse | null>(null);
  let deletingWindow = $state(false);
  let editingWindow = $state<MigrationApplyWindowResponse | null>(null);

  const windowFormValid = $derived(
    winName.trim().length > 0 && winDays.size > 0 && winStart < winEnd,
  );

  async function loadWindows() {
    windowsLoading = true;
    try {
      const r = await api.engine.migrations.listApplyWindows(connId, { connection_scope: "all", limit: 100 });
      if (r.ok) windows = r.data.items;
      else scopedToast(r.meta.status, "Couldn't load apply windows", failureMessage(r));
    } catch {
      toast.error("Network error");
    } finally {
      windowsLoading = false;
    }
  }

  function resetWindowForm() {
    winName = ""; winTimezone = "UTC"; winDays = new Set(); winStart = "02:00"; winEnd = "04:00";
    winRiskLevels = new Set(["destructive"]);
    editingWindow = null;
  }

  function startEditWindow(w: MigrationApplyWindowResponse) {
    editingWindow = w;
    winName = w.name;
    winTimezone = w.timezone;
    winDays = new Set(w.days_of_week);
    winStart = w.start_time.slice(0, 5);
    winEnd = w.end_time.slice(0, 5);
    winRiskLevels = new Set(w.applies_to_risk_levels);
    showCreateWindow = true;
  }

  async function saveWindow() {
    if (!windowFormValid) return;
    savingWindow = true;
    try {
      const r = editingWindow
        ? await api.engine.migrations.updateApplyWindow(connId, editingWindow.id, {
            idempotency_key: newIdempotencyKey(),
            name: winName.trim(),
            timezone: winTimezone.trim() || "UTC",
            days_of_week: [...winDays].sort(),
            start_time: winStart,
            end_time: winEnd,
            applies_to_risk_levels: [...winRiskLevels],
          })
        : await api.engine.migrations.createApplyWindow(connId, {
            idempotency_key: newIdempotencyKey(),
            connection_scope: "connection",
            name: winName.trim(),
            timezone: winTimezone.trim() || "UTC",
            days_of_week: [...winDays].sort(),
            start_time: winStart,
            end_time: winEnd,
            applies_to_risk_levels: [...winRiskLevels],
          });
      if (r.ok) {
        toast.success(editingWindow ? "Window updated" : "Window created");
        showCreateWindow = false;
        resetWindowForm();
        await loadWindows();
      } else {
        scopedToast(r.meta.status, "Save failed", failureMessage(r));
      }
    } catch {
      toast.error("Network error");
    } finally {
      savingWindow = false;
    }
  }

  async function confirmDeleteWindow() {
    if (!deleteTarget) return;
    deletingWindow = true;
    try {
      const r = await api.engine.migrations.deleteApplyWindow(connId, deleteTarget.id, {
        idempotency_key: newIdempotencyKey(),
        confirm_delete: true,
      });
      if (r.ok) { toast.success("Window deleted"); deleteTarget = null; await loadWindows(); }
      else scopedToast(r.meta.status, "Delete failed", failureMessage(r));
    } catch {
      toast.error("Network error");
    } finally {
      deletingWindow = false;
    }
  }

  function dayLabels(days: number[]): string {
    return days.map((d) => DAYS.find((x) => x.v === d)?.label ?? d).join(", ");
  }

  // ─── Force-audit log ──────────────────────────────────────────────────
  let auditLoading = $state(true);
  let audits = $state<MigrationForceAuditResponse[]>([]);
  let auditTotal = $state(0);

  async function loadAudits() {
    auditLoading = true;
    try {
      const r = await api.engine.migrations.listForceAudits(connId, { limit: 50, sort_direction: "desc" });
      if (r.ok) { audits = r.data.items; auditTotal = r.data.total; }
      else scopedToast(r.meta.status, "Couldn't load force-apply audit log", failureMessage(r));
    } catch {
      toast.error("Network error");
    } finally {
      auditLoading = false;
    }
  }

  function selectTab(t: Tab) {
    activeTab = t;
    if (t === "windows" && windows.length === 0 && !windowsLoading) void loadWindows();
    if (t === "audit" && audits.length === 0 && !auditLoading) void loadAudits();
  }

  // ─── Baseline ───────────────────────────────────────────────────────────
  let retryingBaseline = $state(false);
  let reonboardOpen = $state(false);
  let reonboardReason = $state("");
  let reonboarding = $state(false);
  let reonboardError = $state<string | null>(null);

  const reonboardReasonError = $derived(validateReonboardReason(reonboardReason));

  async function retryBaseline() {
    retryingBaseline = true;
    try {
      const result = await api.engine.connections.retryBaseline(connId);
      if (result.ok) {
        await invalidate("app:connection");
        if (result.data.lifecycle_state === "ready") {
          toast.success("Baseline ready", "Migrations and schema editing are now available.");
        }
      } else {
        const kind = api.engine.connections.classifyRetryBaselineFailure(result);
        const outcome = classifyRetryBaselineOutcome(kind, result);
        toast.error(outcome.title, outcome.message);
      }
    } catch {
      toast.error("Network error retrying baseline");
    } finally {
      retryingBaseline = false;
    }
  }

  function openReonboard() {
    reonboardReason = "";
    reonboardError = null;
    reonboardOpen = true;
  }

  async function submitReonboard() {
    if (reonboardReasonError) {
      reonboardError = reonboardReasonError;
      return;
    }
    reonboarding = true;
    reonboardError = null;
    try {
      const result = await api.engine.connections.reonboardBaseline(connId, { reason: reonboardReason.trim() });
      if (result.ok && result.meta.status === 409) {
        reonboardError = baselineErrorMessage(result.data.baseline_state);
      } else if (result.ok) {
        toast.success("Baseline re-onboarded", "A fresh baseline was created from the current database state.");
        reonboardOpen = false;
        reonboardReason = "";
        await invalidate("app:connection");
      } else {
        const kind = api.engine.connections.classifyReonboardBaselineFailure(result);
        const outcome = classifyReonboardBaselineOutcome(kind, result);
        reonboardError = outcome.message;
      }
    } catch {
      reonboardError = "Network error during re-onboard.";
    } finally {
      reonboarding = false;
    }
  }

  onMount(loadPolicy);
</script>

<svelte:head>
  <title>Governance — {conn?.name ?? "Connection"}</title>
</svelte:head>

<div class="pg">
  <header class="pg__header">
    <div>
      <h1 class="pg__title">Governance</h1>
      <p class="pg__subtitle">Baseline, approvals, apply windows, and force-apply audit for this connection.</p>
    </div>
  </header>

  {#if isReadOnly}
    <div class="banner banner--warn">
      <svg width="13" height="13" viewBox="0 0 13 13" fill="none"><rect x="0.5" y="5" width="12" height="7.5" rx="1" stroke="currentColor" stroke-width="1.1"/><path d="M3 5V3.5a3.5 3.5 0 0 1 7 0V5" stroke="currentColor" stroke-width="1.1" stroke-linecap="round"/></svg>
      <p>Read-only connection — governance settings can't be changed here.</p>
    </div>
  {/if}

  <div class="tabs" role="tablist">
    <button role="tab" aria-selected={activeTab === "baseline"} class="tab {activeTab === 'baseline' ? 'tab--active' : ''}" onclick={() => selectTab("baseline")}>
      Baseline
      {#if conn?.lifecycle_state === "baseline_required"}<span class="tab-dot" aria-hidden="true"></span>{/if}
    </button>
    <button role="tab" aria-selected={activeTab === "policy"} class="tab {activeTab === 'policy' ? 'tab--active' : ''}" onclick={() => selectTab("policy")}>Policy</button>
    <button role="tab" aria-selected={activeTab === "windows"} class="tab {activeTab === 'windows' ? 'tab--active' : ''}" onclick={() => selectTab("windows")}>Apply windows</button>
    <button role="tab" aria-selected={activeTab === "audit"} class="tab {activeTab === 'audit' ? 'tab--active' : ''}" onclick={() => selectTab("audit")}>Force-apply audit</button>
  </div>

  <!-- ═══════════════ Baseline ═══════════════ -->
  {#if activeTab === "baseline"}
    <p class="section-hint">
      The baseline is the zero-point migration snapshot introspected from this connection's schema. It must
      succeed before migrations or schema editing are available. Retrying and re-onboarding are gated at the
      <strong>owner or admin</strong> role.
      {#if !canManageThisBaseline}You need the owner or admin role to manage baseline initialization.{/if}
    </p>

    {#if conn?.baseline_state}
      <div class="panel">
        <div class="baseline-status-row">
          <span class="group-label">Lifecycle state</span>
          {#if conn.lifecycle_state === "ready"}
            <span class="pill pill--live">Ready</span>
          {:else}
            <span class="pill pill--risk-risky">Baseline required</span>
          {/if}
        </div>

        <div class="baseline-status-row">
          <span class="group-label">Last attempt</span>
          {#if conn.baseline_state.last_attempt_status === "valid_snapshot"}
            <span class="pill pill--live">Valid snapshot</span>
          {:else if conn.baseline_state.last_attempt_status === "failed"}
            <span class="pill pill--risk-destructive">Failed</span>
          {:else}
            <span class="stat">Not yet attempted</span>
          {/if}
        </div>

        {#if conn.baseline_state.migration_id}
          <div class="baseline-status-row">
            <span class="group-label">Baseline migration</span>
            <a class="stat" href="{`/w/${slug}/connections/${connId}/migrations/${conn.baseline_state.migration_id}`}">
              {conn.baseline_state.migration_version ?? conn.baseline_state.migration_id} →
            </a>
          </div>
        {/if}

        {#if conn.baseline_state.last_attempt_status === "failed"}
          <div class="banner banner--warn">
            <svg width="13" height="13" viewBox="0 0 13 13" fill="none"><path d="M6.5 1.5L11.5 11H1.5L6.5 1.5z" stroke="currentColor" stroke-width="1.1" stroke-linejoin="round"/><path d="M6.5 5v3M6.5 9.5v.5" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/></svg>
            <p>{baselineErrorMessage(conn.baseline_state)}</p>
          </div>
        {/if}

        {#if canManageThisBaseline}
          <div class="panel__footer">
            <span class="version-hint">Actions require a written reason for re-onboard — this destroys migration lineage.</span>
            <div class="baseline-actions">
              {#if conn.baseline_state.retry_available}
                <button class="btn btn--ghost" onclick={retryBaseline} disabled={retryingBaseline}>
                  {#if retryingBaseline}<span class="spin"></span>Retrying…{:else}Retry baseline{/if}
                </button>
              {/if}
              <button class="btn btn--danger" onclick={openReonboard}>
                Re-onboard baseline…
              </button>
            </div>
          </div>
        {/if}
      </div>
    {:else}
      <div class="empty">
        <h2 class="empty__title">No baseline state available</h2>
        <p class="empty__body">This connection hasn't reported baseline status yet.</p>
      </div>
    {/if}
  {/if}

  <!-- ═══════════════ Policy ═══════════════ -->
  {#if activeTab === "policy"}
    {#if policyLoading}
      <div class="skel-block"></div>
    {:else}
      <div class="panel">
        <p class="section-hint">
          This is a full-replace control panel gated at the <strong>owner</strong> role — save deliberately,
          it changes what every user in the workspace is allowed to do.
          {#if !isOwner}You need the owner role to change these settings.{/if}
        </p>

        <div class="field-group">
          <span class="group-label">Minimum approvals by risk level</span>
          <div class="risk-grid">
            {#each RISK_LEVELS as lvl (lvl)}
              <label class="risk-row">
                <span class="risk-row__name">{lvl.replace("_", " ")}</span>
                <input
                  type="number" min="0" max="10" class="num-input"
                  value={minApprovals[lvl] ?? 0}
                  disabled={isReadOnly || !isOwner}
                  oninput={(e) => (minApprovals = { ...minApprovals, [lvl]: Number((e.target as HTMLInputElement).value) })}
                />
              </label>
            {/each}
          </div>
        </div>

        <div class="field-group">
          <span class="group-label">Review required for</span>
          <div class="chip-row">
            {#each RISK_LEVELS as lvl (lvl)}
              <button class="risk-chip {reviewRequired.has(lvl) ? 'risk-chip--active' : ''}" disabled={isReadOnly || !isOwner}
                onclick={() => (reviewRequired = toggleSet(reviewRequired, lvl))}>{lvl.replace("_", " ")}</button>
            {/each}
          </div>
        </div>

        <div class="field-group">
          <span class="group-label">Backup required for</span>
          <div class="chip-row">
            {#each RISK_LEVELS as lvl (lvl)}
              <button class="risk-chip {backupRequired.has(lvl) ? 'risk-chip--active' : ''}" disabled={isReadOnly || !isOwner}
                onclick={() => (backupRequired = toggleSet(backupRequired, lvl))}>{lvl.replace("_", " ")}</button>
            {/each}
          </div>
          <label class="inline-num">
            <span>Backup must be fresher than</span>
            <input type="number" min="0" class="num-input" bind:value={backupFreshnessMinutes} disabled={isReadOnly || !isOwner} placeholder="—" />
            <span>minutes</span>
          </label>
        </div>

        <div class="field-group">
          <span class="group-label">Apply window required for</span>
          <div class="chip-row">
            {#each RISK_LEVELS as lvl (lvl)}
              <button class="risk-chip {applyWindowRequired.has(lvl) ? 'risk-chip--active' : ''}" disabled={isReadOnly || !isOwner}
                onclick={() => (applyWindowRequired = toggleSet(applyWindowRequired, lvl))}>{lvl.replace("_", " ")}</button>
            {/each}
          </div>
        </div>

        <div class="field-group field-group--switches">
          <label class="switch-row">
            <input type="checkbox" bind:checked={selfApprovalAllowed} disabled={isReadOnly || !isOwner} />
            <span>Allow self-approval</span>
          </label>
          <label class="switch-row">
            <input type="checkbox" bind:checked={emergencyForceApplyAllowed} disabled={isReadOnly || !isOwner} />
            <span>Allow emergency force-apply</span>
          </label>
          <label class="switch-row">
            <input type="checkbox" bind:checked={forceApplyBypassWindows} disabled={isReadOnly || !isOwner} />
            <span>Force-apply bypasses apply windows</span>
          </label>
        </div>

        <div class="field-group">
          <span class="group-label">Retention</span>
          <label class="inline-num">
            <span>Keep governance events for</span>
            <input type="number" min="0" class="num-input" bind:value={eventRetentionDays} disabled={isReadOnly || !isOwner} placeholder="forever" />
            <span>days</span>
          </label>
        </div>

        {#if !isReadOnly && isOwner}
          <div class="panel__footer">
            <span class="version-hint">Policy version {expectedVersion}</span>
            <button class="btn btn--primary" onclick={savePolicy} disabled={savingPolicy}>
              {#if savingPolicy}<span class="spin"></span>Saving…{:else}Save policy{/if}
            </button>
          </div>
        {/if}
      </div>
    {/if}
  {/if}

  <!-- ═══════════════ Apply windows ═══════════════ -->
  {#if activeTab === "windows"}
    <div class="tab-actions">
      <p class="section-hint">
        Windows restrict when migrations of certain risk levels may apply. Day + time based,
        does not support overnight (end-before-start) ranges.
      </p>
      {#if !isReadOnly}
        <button class="btn btn--primary" onclick={() => { resetWindowForm(); showCreateWindow = true; }}>
          <svg width="13" height="13" viewBox="0 0 13 13" fill="none"><path d="M6.5 2v9M2 6.5h9" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>
          New window
        </button>
      {/if}
    </div>

    {#if showCreateWindow && !isReadOnly}
      <div class="create-form">
        <div class="create-form__head">
          <h2 class="create-form__title">{editingWindow ? "Edit window" : "New apply window"}</h2>
          <button class="btn btn--ghost btn--icon" onclick={() => { showCreateWindow = false; resetWindowForm(); }} aria-label="Close">
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none"><path d="M2 2l10 10M12 2L2 12" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg>
          </button>
        </div>
        <div class="create-form__body">
          <div class="field">
            <label class="field__label" for="w-name">Name</label>
            <input id="w-name" class="field__input" bind:value={winName} placeholder="Tuesday maintenance" maxlength="120" />
          </div>
          <div class="field">
            <label class="field__label" for="w-tz">Timezone</label>
            <input id="w-tz" class="field__input" bind:value={winTimezone} placeholder="UTC" maxlength="64" />
          </div>
          <div class="field">
            <span class="field__label">Days</span>
            <div class="day-grid">
              {#each DAYS as d (d.v)}
                <button class="day-chip {winDays.has(d.v) ? 'day-chip--active' : ''}"
                  onclick={() => (winDays = toggleDay(winDays, d.v))}>
                  {d.label}
                </button>
              {/each}
            </div>
          </div>
          <div class="time-grid">
            <div class="field">
              <label class="field__label" for="w-start">Start time</label>
              <input id="w-start" type="time" class="field__input" bind:value={winStart} />
            </div>
            <div class="field">
              <label class="field__label" for="w-end">End time</label>
              <input id="w-end" type="time" class="field__input" bind:value={winEnd} />
            </div>
          </div>
          {#if winStart >= winEnd}
            <span class="field__error">End time must be after start time — overnight windows aren't supported.</span>
          {/if}
          <div class="field">
            <span class="field__label">Applies to risk levels</span>
            <div class="chip-row">
              {#each RISK_LEVELS as lvl (lvl)}
                <button class="risk-chip {winRiskLevels.has(lvl) ? 'risk-chip--active' : ''}" onclick={() => (winRiskLevels = toggleSet(winRiskLevels, lvl))}>
                  {lvl.replace("_", " ")}
                </button>
              {/each}
            </div>
          </div>
        </div>
        <div class="create-form__footer">
          <button class="btn btn--ghost" onclick={() => { showCreateWindow = false; resetWindowForm(); }}>Cancel</button>
          <button class="btn btn--primary" onclick={saveWindow} disabled={savingWindow || !windowFormValid}>
            {#if savingWindow}<span class="spin"></span>Saving…{:else}{editingWindow ? "Save changes" : "Create window"}{/if}
          </button>
        </div>
      </div>
    {/if}

    {#if windowsLoading}
      <div class="skel-block"></div>
    {:else if windows.length === 0}
      <div class="empty">
        <h2 class="empty__title">No apply windows configured</h2>
        <p class="empty__body">Without windows, migrations of any risk level can apply at any time.</p>
      </div>
    {:else}
      <div class="list" role="list">
        {#each windows as w (w.id)}
          <article class="card" role="listitem">
            <div class="card__body">
              <div class="card__meta-row">
                <span class="pill {w.is_active ? 'pill--live' : 'pill--archived'}">{w.is_active ? "Active" : "Disabled"}</span>
                {#if w.connection_id === null}<span class="gen-badge">workspace-wide</span>{/if}
              </div>
              <span class="card__name">{w.name}</span>
              <div class="card__stats">
                <span class="stat">{dayLabels(w.days_of_week)}</span>
                <span class="stat mono">{w.start_time.slice(0,5)}–{w.end_time.slice(0,5)} {w.timezone}</span>
                <span class="stat">{w.applies_to_risk_levels.map((r) => r.replace("_", " ")).join(", ") || "no risk levels set"}</span>
              </div>
            </div>
            {#if !isReadOnly}
              <div class="card__actions">
                <button class="btn btn--sm btn--ghost" onclick={() => startEditWindow(w)}>Edit</button>
                <button class="btn btn--sm btn--danger" onclick={() => (deleteTarget = w)}>Delete</button>
              </div>
            {/if}
          </article>
        {/each}
      </div>
    {/if}
  {/if}

  <!-- ═══════════════ Force-apply audit ═══════════════ -->
  {#if activeTab === "audit"}
    <p class="section-hint">Every force-apply is recorded here with who, when, and why — read-only.</p>
    {#if auditLoading}
      <div class="skel-block"></div>
    {:else if audits.length === 0}
      <div class="empty">
        <h2 class="empty__title">No force-applies recorded</h2>
        <p class="empty__body">Nobody has bypassed governance blocking on this connection.</p>
      </div>
    {:else}
      <div class="list" role="list">
        {#each audits as a (a.id)}
          <article class="card card--audit" role="listitem">
            <div class="card__body">
              <div class="card__meta-row">
                {#if a.risk_level}<span class="pill pill--risk-{a.risk_level}">{a.risk_level.replace("_", " ")}</span>{/if}
                <span class="stat">{fmtDateLong(a.created_at)}</span>
              </div>
              <p class="card__reason">{a.reason}</p>
              <div class="card__stats">
                {#if a.backup_id}<span class="stat">backup: <code>{a.backup_id.slice(0, 8)}</code></span>{/if}
                <span class="stat">migration: <code>{a.migration_id.slice(0, 8)}</code></span>
              </div>
            </div>
          </article>
        {/each}
      </div>
      {#if auditTotal > audits.length}
        <p class="section-hint">Showing {audits.length} of {auditTotal} most recent.</p>
      {/if}
    {/if}
  {/if}
</div>

<!-- ─── Delete window confirm ─── -->
{#if deleteTarget}
  <div class="modal-backdrop" role="presentation" tabindex="-1" onclick={() => (deleteTarget = null)} onkeydown={(e) => e.key === "Escape" && (deleteTarget = null)}>
    <div class="modal" role="dialog" aria-modal="true" tabindex="-1" onclick={(e) => e.stopPropagation()} onkeydown={(e) => e.stopPropagation()}>
      <div class="modal__head"><h2 class="modal__title">Delete "{deleteTarget.name}"?</h2></div>
      <div class="modal__body"><p class="modal__text">This apply window will no longer restrict when migrations can run. This can't be undone.</p></div>
      <div class="modal__footer">
        <button class="btn btn--ghost" onclick={() => (deleteTarget = null)}>Cancel</button>
        <button class="btn btn--danger" onclick={confirmDeleteWindow} disabled={deletingWindow}>
          {#if deletingWindow}<span class="spin"></span>Deleting…{:else}Delete window{/if}
        </button>
      </div>
    </div>
  </div>
{/if}

<!-- ─── Re-onboard baseline confirm ─── -->
{#if reonboardOpen}
  <div class="modal-backdrop" role="presentation" tabindex="-1" onclick={() => (reonboardOpen = false)} onkeydown={(e) => e.key === "Escape" && (reonboardOpen = false)}>
    <div class="modal" role="dialog" aria-modal="true" tabindex="-1" onclick={(e) => e.stopPropagation()} onkeydown={(e) => e.stopPropagation()}>
      <div class="modal__head"><h2 class="modal__title">Re-onboard baseline</h2></div>
      <div class="modal__body">
        <p class="modal__text">
          This destroys the existing migration lineage for <strong>{conn?.name}</strong> and creates a fresh
          baseline from the database's current state. This cannot be undone.
        </p>
        <label class="field__label" for="reonboard-reason">Reason (required)</label>
        <textarea
          id="reonboard-reason"
          class="field__input reonboard-textarea"
          rows="3"
          maxlength="2000"
          bind:value={reonboardReason}
          placeholder="e.g. Database was migrated externally by the DBA team and needs a fresh baseline."
          disabled={reonboarding}
        ></textarea>
        <div class="reonboard-charcount">{reonboardReason.length}/2000</div>
        {#if reonboardError}
          <p class="field__error">{reonboardError}</p>
        {/if}
      </div>
      <div class="modal__footer">
        <button class="btn btn--ghost" onclick={() => (reonboardOpen = false)} disabled={reonboarding}>Cancel</button>
        <button class="btn btn--danger" onclick={submitReonboard} disabled={reonboarding || !!reonboardReasonError}>
          {#if reonboarding}<span class="spin"></span>Re-onboarding…{:else}Re-onboard{/if}
        </button>
      </div>
    </div>
  </div>
{/if}

<style>
  .mono { font-family: var(--font-mono); }
  .pg { max-width: 1040px; margin: 0 auto; padding: 1.75rem 1.75rem 5rem; display: flex; flex-direction: column; gap: 1rem; }

  .pg__header { display: flex; align-items: flex-start; justify-content: space-between; gap: 1rem; }
  .pg__title { font-family: var(--font-mono); font-size: 1.375rem; font-weight: 700; color: var(--text-primary); letter-spacing: -0.025em; margin: 0 0 3px; }
  .pg__subtitle { font-size: 0.8125rem; color: var(--text-muted); margin: 0; }

  .banner { display: flex; align-items: flex-start; gap: 0.75rem; padding: 0.875rem 1.125rem; border-radius: 10px; border: 1px solid; font-size: 0.8125rem; line-height: 1.5; }
  .banner--warn { background: color-mix(in oklab, var(--warning) 7%, var(--surface)); border-color: var(--warning-border); color: var(--text-secondary); }
  .banner--warn svg { color: var(--warning); flex-shrink: 0; margin-top: 1px; }
  .banner p { margin: 0; }

  .section-hint { font-size: 0.8125rem; color: var(--text-muted); line-height: 1.6; margin: 0; max-width: 70ch; }
  .section-hint strong { color: var(--text-primary); }

  .tabs { display: flex; border-bottom: 2px solid var(--border); overflow-x: auto; scrollbar-width: none; }
  .tabs::-webkit-scrollbar { display: none; }
  .tab { display: inline-flex; align-items: center; gap: 7px; padding: .5rem 1rem; font-size: 0.875rem; font-weight: 500; color: var(--text-muted); background: none; border: none; border-bottom: 2px solid transparent; margin-bottom: -2px; cursor: pointer; white-space: nowrap; font-family: var(--font-sans); transition: color .15s, border-color .15s; }
  .tab:hover { color: var(--text-primary); }
  .tab--active { color: var(--brand); border-bottom-color: var(--brand); font-weight: 600; }
  .tab-dot { width: 6px; height: 6px; border-radius: 50%; background: var(--warning); flex-shrink: 0; }

  .panel { background: var(--surface); border: 1px solid var(--border); border-radius: 14px; padding: 1.5rem; display: flex; flex-direction: column; gap: 1.25rem; }
  .panel__footer { display: flex; align-items: center; justify-content: space-between; padding-top: 1rem; border-top: 1px solid var(--border); gap: 1rem; flex-wrap: wrap; }
  .version-hint { font-size: 0.75rem; color: var(--text-muted); font-family: var(--font-mono); }

  .baseline-status-row { display: flex; align-items: center; justify-content: space-between; gap: 0.75rem; padding: 0.5rem 0; border-bottom: 1px solid var(--border); }
  .baseline-status-row:last-of-type { border-bottom: none; }
  .baseline-actions { display: flex; align-items: center; gap: 0.5rem; }
  .reonboard-textarea { width: 100%; resize: vertical; margin-top: 0.375rem; }
  .reonboard-charcount { align-self: flex-end; font-size: 0.6875rem; color: var(--text-muted); margin-top: 2px; }

  .field-group { display: flex; flex-direction: column; gap: 0.625rem; }
  .field-group--switches { gap: 0.5rem; }
  .group-label { font-size: 0.75rem; font-weight: 700; color: var(--text-secondary); }

  .risk-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(200px, 1fr)); gap: 0.5rem; }
  .risk-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 0.4375rem 0.75rem; background: var(--surface-subtle); border: 1px solid var(--border); border-radius: 8px; }
  .risk-row__name { font-size: 0.8125rem; color: var(--text-primary); text-transform: capitalize; }
  .num-input { width: 60px; padding: 3px 6px; font-size: 0.8125rem; border-radius: 6px; border: 1px solid var(--border); background: var(--surface); color: var(--text-primary); font-family: var(--font-mono); text-align: right; }

  .chip-row { display: flex; gap: 5px; flex-wrap: wrap; }
  .risk-chip { padding: 4px 12px; border-radius: 999px; font-size: 0.75rem; font-weight: 500; background: var(--surface); border: 1px solid var(--border); color: var(--text-secondary); cursor: pointer; font-family: var(--font-sans); transition: all .12s; text-transform: capitalize; }
  .risk-chip:hover:not(:disabled) { border-color: var(--border-strong); }
  .risk-chip:disabled { opacity: .5; cursor: not-allowed; }
  .risk-chip--active { background: var(--brand-subtle); border-color: var(--brand-border); color: var(--brand); font-weight: 600; }

  .inline-num { display: flex; align-items: center; gap: 8px; font-size: 0.8125rem; color: var(--text-secondary); }

  .switch-row { display: flex; align-items: center; gap: 8px; font-size: 0.8125rem; color: var(--text-secondary); cursor: pointer; }
  .switch-row input { accent-color: var(--brand); width: 15px; height: 15px; }

  .tab-actions { display: flex; align-items: flex-start; justify-content: space-between; gap: 1rem; flex-wrap: wrap; }

  .create-form { background: var(--surface); border: 1px solid var(--brand-border); border-radius: 14px; overflow: hidden; }
  .create-form__head { display: flex; align-items: center; justify-content: space-between; padding: 1rem 1.25rem; border-bottom: 1px solid var(--border); }
  .create-form__title { font-size: 0.9375rem; font-weight: 700; color: var(--text-primary); margin: 0; }
  .create-form__body { padding: 1.25rem; display: flex; flex-direction: column; gap: 1rem; }
  .create-form__footer { display: flex; justify-content: flex-end; gap: 0.5rem; padding: 0.875rem 1.25rem; background: var(--surface-subtle); border-top: 1px solid var(--border); }

  .day-grid { display: flex; gap: 5px; }
  .day-chip { width: 42px; padding: 6px 0; border-radius: 8px; font-size: 0.75rem; font-weight: 600; background: var(--surface-subtle); border: 1px solid var(--border); color: var(--text-secondary); cursor: pointer; font-family: var(--font-sans); }
  .day-chip--active { background: var(--brand-subtle); border-color: var(--brand-border); color: var(--brand); }
  .time-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 1rem; }

  .field { display: flex; flex-direction: column; gap: 5px; }
  .field__label { font-size: 0.75rem; font-weight: 600; color: var(--text-secondary); display: flex; align-items: center; gap: 5px; }
  .field__input { padding: 0.4375rem 0.75rem; font-family: var(--font-sans); font-size: 0.875rem; color: var(--text-primary); background: var(--surface-subtle); border: 1px solid var(--border); border-radius: 8px; outline: none; }
  .field__input:focus { border-color: var(--brand); background: var(--surface); }
  .field__error { font-size: 0.75rem; color: var(--error); }

  .list { display: flex; flex-direction: column; }
  .card { display: flex; align-items: flex-start; background: var(--surface); border: 1px solid var(--border); margin-top: -1px; padding: 0.875rem 1.125rem; gap: 0.75rem; }
  .list .card:first-child { border-radius: 12px 12px 0 0; margin-top: 0; }
  .list .card:last-child { border-radius: 0 0 12px 12px; }
  .list .card:only-child { border-radius: 12px; }
  .card:hover { z-index: 1; border-color: var(--border-strong); }
  .card--audit { border-left: 3px solid var(--warning); }
  .card__body { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 5px; }
  .card__meta-row { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
  .card__name { font-size: 0.9375rem; font-weight: 600; color: var(--text-primary); }
  .card__reason { font-size: 0.8125rem; color: var(--text-primary); margin: 0; line-height: 1.5; }
  .card__stats { display: flex; align-items: center; gap: 1rem; flex-wrap: wrap; margin-top: 2px; }
  .card__actions { display: flex; gap: 5px; flex-shrink: 0; }
  .stat { font-size: 0.75rem; color: var(--text-muted); }
  .stat code { font-family: var(--font-mono); }

  .pill { display: inline-flex; align-items: center; gap: 4px; padding: 2px 8px; border-radius: 999px; font-size: 0.6875rem; font-weight: 700; border: 1px solid; text-transform: capitalize; }
  .pill--live { color: var(--success); background: var(--success-subtle); border-color: var(--success-border); }
  .pill--archived { color: var(--text-muted); background: var(--surface-subtle); border-color: var(--border); }
  .pill--risk-safe { color: var(--success); background: var(--success-subtle); border-color: var(--success-border); }
  .pill--risk-normal { color: var(--text-muted); background: var(--surface-subtle); border-color: var(--border); }
  .pill--risk-risky { color: var(--warning); background: var(--warning-subtle); border-color: var(--warning-border); }
  .pill--risk-destructive, .pill--risk-security_sensitive { color: var(--error); background: var(--error-subtle); border-color: var(--error-border); }

  .gen-badge { font-size: 0.5625rem; font-weight: 700; text-transform: uppercase; letter-spacing: .05em; color: var(--text-muted); background: var(--surface-subtle); border: 1px solid var(--border); padding: 1px 5px; border-radius: 3px; }

  .btn { display: inline-flex; align-items: center; gap: 6px; padding: 0.4375rem 0.875rem; border-radius: 8px; font-size: 0.8125rem; font-weight: 600; cursor: pointer; font-family: var(--font-sans); border: 1px solid transparent; transition: all .15s; white-space: nowrap; }
  .btn:disabled { opacity: .45; cursor: not-allowed; }
  .btn--icon { padding: 0.4375rem; }
  .btn--sm { padding: 0.3125rem 0.625rem; font-size: 0.75rem; }
  .btn--primary { background: var(--brand); color: #fff; border-color: var(--brand); }
  .btn--primary:hover:not(:disabled) { background: var(--brand-hover); border-color: var(--brand-hover); }
  .btn--ghost { background: transparent; color: var(--text-secondary); border-color: var(--border); }
  .btn--ghost:hover:not(:disabled) { background: var(--surface-subtle); border-color: var(--border-strong); }
  .btn--danger { background: var(--error-subtle); color: var(--error); border-color: var(--error-border); }
  .btn--danger:hover:not(:disabled) { background: color-mix(in oklab, var(--error) 15%, transparent); }

  .empty { display: flex; flex-direction: column; align-items: center; gap: 0.875rem; padding: 3.5rem 2rem; text-align: center; }
  .empty__title { font-size: 1.0625rem; font-weight: 700; color: var(--text-primary); margin: 0; font-family: var(--font-mono); }
  .empty__body { font-size: 0.875rem; color: var(--text-muted); margin: 0; max-width: 44ch; line-height: 1.6; }

  .skel-block { height: 200px; border-radius: 14px; background: linear-gradient(90deg, var(--surface-subtle) 25%, var(--border) 50%, var(--surface-subtle) 75%); background-size: 200% 100%; animation: shimmer 1.6s ease-in-out infinite; }

  .modal-backdrop { position: fixed; inset: 0; background: rgba(0,0,0,.48); z-index: var(--z-modal); display: flex; align-items: center; justify-content: center; padding: 1.5rem; backdrop-filter: blur(3px); }
  .modal { background: var(--surface); border: 1px solid var(--border); border-radius: 16px; width: 100%; max-width: 460px; overflow: hidden; box-shadow: var(--shadow-xl); }
  .modal__head { padding: 1.25rem 1.5rem 0; }
  .modal__title { font-size: 1rem; font-weight: 700; color: var(--text-primary); margin: 0; font-family: var(--font-mono); }
  .modal__body { padding: 1rem 1.5rem 1.25rem; }
  .modal__text { font-size: 0.875rem; color: var(--text-secondary); line-height: 1.6; margin: 0; }
  .modal__footer { display: flex; justify-content: flex-end; gap: .5rem; padding: 1rem 1.5rem; background: var(--surface-subtle); border-top: 1px solid var(--border); }

  .spin { width: 13px; height: 13px; border: 1.5px solid rgba(255,255,255,.3); border-top-color: #fff; border-radius: 50%; animation: rotate .6s linear infinite; flex-shrink: 0; }
  @keyframes rotate { to { transform: rotate(360deg); } }
  @keyframes shimmer { 0% { background-position: 200% 0; } 100% { background-position: -200% 0; } }

  @media (max-width: 640px) {
    .pg { padding: 1rem 1rem 3rem; }
    .card { flex-direction: column; }
    .risk-grid { grid-template-columns: 1fr; }
    .time-grid { grid-template-columns: 1fr; }
  }
</style>
