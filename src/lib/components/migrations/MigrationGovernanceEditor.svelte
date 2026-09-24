<script lang="ts">
  import { page } from "$app/stores";
  import { goto } from "$app/navigation";
  import { onDestroy } from "svelte";
  import { createCalyphantApi } from "$lib/api";
  import type {
    MigrationApplyWindowResponse,
    MigrationApprovalPolicyRiskLevel,
    MigrationEnvironmentResponse,
    MigrationGovernancePolicyResponse,
  } from "$lib/api/types";
  import { readAccessToken } from "$lib/utils/auth-cookies";
  import { createMigrationEventRefreshDispatcher } from "$lib/stores/migrations/event-refresh-dispatcher.svelte";
  import {
    createGovernancePolicyFetchersFromApi,
    createGovernancePolicyState,
    GOVERNANCE_POLICY_RISK_LEVELS,
    isGovernancePolicyFieldExplicit,
    readGovernancePolicyField,
    type GovernancePolicyFieldKey,
  } from "$lib/stores/migrations/governance-policy-state.svelte";
  import MigrationGovernanceVersionMismatchModal from "$lib/components/migrations/MigrationGovernanceVersionMismatchModal.svelte";
  import MigrationApplyWindowCreateModal from "$lib/components/migrations/MigrationApplyWindowCreateModal.svelte";
  import MigrationApplyWindowEditModal from "$lib/components/migrations/MigrationApplyWindowEditModal.svelte";
  import MigrationApplyWindowDeleteModal from "$lib/components/migrations/MigrationApplyWindowDeleteModal.svelte";

  interface Props {
    connectionId: string;
    connectionName?: string;
    initialEnvironmentId?: string | null;
    readOnly?: boolean;
    /** Back link above the editor. Omit to hide (embedded contexts). */
    timelineHref?: string | null;
    /** Sync environment scope to ?environment_id=. Disable when embedded. */
    syncEnvironmentToUrl?: boolean;
    /**
     * Environment choices for the scope picker. When provided, scope is a
     * dropdown instead of a raw id input. Omit to keep the legacy input
     * (full-page contexts that don't load the environment list).
     */
    environmentChoices?: MigrationEnvironmentResponse[] | null;
    /** Open the environment create flow. Rendered as "New" next to the dropdown. */
    onCreateEnvironment?: (() => void) | null;
  }

  let {
    connectionId,
    connectionName = "",
    initialEnvironmentId = null,
    readOnly = false,
    timelineHref = null,
    syncEnvironmentToUrl = true,
    environmentChoices = null,
    onCreateEnvironment = null,
  }: Props = $props();

  const api = createCalyphantApi({ getAccessToken: () => readAccessToken() });

  // Props are fixed for the instance lifetime (callers {#key} by connection),
  // but derive anyway so a recreated state module always sees fresh values.
  const initialConnId = $derived(connectionId);
  const initialEnvId = $derived(initialEnvironmentId);

  const dispatcher = createMigrationEventRefreshDispatcher();
  // The state module is intentionally created once per instance; callers
  // {#key} by connection so props are fresh.
  const policyState = createGovernancePolicyState({
    connectionId: initialConnId,
    environmentId: initialEnvId,
    fetchers: createGovernancePolicyFetchersFromApi(api.engine.migrations),
    eventDispatcher: dispatcher,
  });

  onDestroy(() => {
    policyState.dispose();
    dispatcher.dispose();
  });

  const snap = $derived(policyState.snapshot);
  const loaded = $derived(snap.policy.status === "loaded" ? snap.policy.data : null);
  const effective = $derived(loaded?.effective_policy ?? null);
  const scopedPolicy = $derived(loaded?.policy ?? null);
  const isReadOnlyConnection = $derived(readOnly);

  // Embedded contexts (workspace settings tab) already provide the page
  // title — render a slim connection + version row instead of the full
  // page header so the editor doesn't nest a page inside a page.
  const embedded = $derived(timelineHref == null);

  const version = $derived(scopedPolicy?.version ?? snap.expectedVersion ?? 0);

  // Field label + hint metadata. Kept in the page (not the state module) so
  // wording stays close to the rendering that uses it.
  interface FieldDescriptor {
    key: GovernancePolicyFieldKey;
    label: string;
    hint: string;
    kind: "risk-level-set" | "role-set" | "boolean" | "number-nullable" | "min-approvals" | "json";
    /** HTML input bounds mirroring the PUT request table constraints. */
    min?: number;
    max?: number;
  }
  const FIELD_META: readonly FieldDescriptor[] = [
    {
      key: "review_required_risk_levels",
      label: "Review required",
      hint: "Risk levels that must have an approval before apply.",
      kind: "risk-level-set",
    },
    {
      key: "backup_required_risk_levels",
      label: "Backup required",
      hint: "Risk levels that require a fresh backup id at apply time.",
      kind: "risk-level-set",
    },
    {
      key: "apply_window_required_risk_levels",
      label: "Apply window required",
      hint: "Risk levels blocked from apply outside a defined apply window.",
      kind: "risk-level-set",
    },
    {
      key: "min_approvals_by_risk",
      label: "Minimum approvals by risk",
      hint: "Approvals per risk level; empty defers to platform defaults.",
      kind: "min-approvals",
    },
    {
      key: "force_apply_allowed_roles",
      label: "Force-apply allowed roles",
      hint: "Roles allowed to bypass approval and backup with a written reason.",
      kind: "role-set",
    },
    {
      key: "active_series_switch_allowed_roles",
      label: "Active-series switch roles",
      hint: "Roles allowed to switch which series is active on this connection.",
      kind: "role-set",
    },
    {
      key: "self_approval_allowed",
      label: "Self-approval allowed",
      hint: "When true, the requester may approve their own migration.",
      kind: "boolean",
    },
    {
      key: "emergency_force_apply_allowed",
      label: "Emergency force-apply",
      hint: "Allow force-apply even when it would violate all other governance.",
      kind: "boolean",
    },
    {
      key: "force_apply_bypass_apply_windows",
      label: "Force-apply bypasses apply windows",
      hint: "Force-apply is permitted outside a defined apply window.",
      kind: "boolean",
    },
    {
      key: "backup_freshness_minutes",
      label: "Backup freshness (minutes)",
      hint: "Maximum age of a backup accepted for the backup-required check.",
      kind: "number-nullable",
      min: 1,
      max: 525_600,
    },
    {
      key: "event_retention_days",
      label: "Event retention (days)",
      hint: "Days migration events are retained before compaction.",
      kind: "number-nullable",
      min: 1,
      max: 3650,
    },
    {
      key: "bundle_retention_days",
      label: "Promotion bundle retention (days)",
      hint: "Days promotion bundles remain downloadable.",
      kind: "number-nullable",
      min: 1,
      max: 3650,
    },
    {
      key: "ai_advisory_retention_days",
      label: "AI advisory retention (days)",
      hint: "Days AI conflict/explanation advisories are retained.",
      kind: "number-nullable",
      min: 1,
      max: 3650,
    },
    {
      key: "sql_preview_redaction_policy",
      label: "SQL preview redaction policy",
      hint: "JSON object controlling redaction rules applied to SQL previews.",
      kind: "json",
    },
  ];

  const ROLE_CHOICES = ["viewer", "editor", "admin", "owner"] as const;
  type RoleChoice = (typeof ROLE_CHOICES)[number];

  function formatRiskLevel(level: MigrationApprovalPolicyRiskLevel): string {
    return level
      .split("_")
      .map((w) => w[0].toUpperCase() + w.slice(1))
      .join(" ");
  }

  function toggleRiskLevel(
    key: GovernancePolicyFieldKey,
    level: MigrationApprovalPolicyRiskLevel
  ): void {
    const current =
      (readGovernancePolicyField(snap, key) as MigrationApprovalPolicyRiskLevel[] | undefined) ??
      [];
    const next = current.includes(level) ? current.filter((l) => l !== level) : [...current, level];
    policyState.setOverride(key, next);
  }

  function toggleRole(key: GovernancePolicyFieldKey, role: RoleChoice): void {
    const current = (readGovernancePolicyField(snap, key) as string[] | undefined) ?? [];
    const next = current.includes(role) ? current.filter((r) => r !== role) : [...current, role];
    policyState.setOverride(key, next);
  }

  function setBoolean(key: GovernancePolicyFieldKey, value: boolean): void {
    policyState.setOverride(key, value);
  }

  function setNumberNullable(key: GovernancePolicyFieldKey, raw: string): void {
    const trimmed = raw.trim();
    if (trimmed === "") {
      // The request type marks these keys as optional non-null. Sending 0 as
      // a stand-in for "unset" would misrepresent intent; instead the field
      // omission is expressed by reverting the override.
      policyState.setOverride(key, undefined);
      return;
    }
    const parsed = Number(trimmed);
    if (Number.isFinite(parsed) && parsed >= 0) {
      policyState.setOverride(key, parsed);
    }
  }

  function setMinApprovals(risk: MigrationApprovalPolicyRiskLevel, raw: string): void {
    const current =
      (readGovernancePolicyField(snap, "min_approvals_by_risk") as
        Record<string, number> | undefined) ?? {};
    const next: Record<string, number> = { ...current };
    const trimmed = raw.trim();
    if (trimmed === "") delete next[risk];
    else {
      const parsed = Number(trimmed);
      if (Number.isFinite(parsed) && parsed >= 0) next[risk] = parsed;
    }
    policyState.setOverride("min_approvals_by_risk", next);
  }

  function readMinApprovalsForRisk(risk: MigrationApprovalPolicyRiskLevel): number | null {
    const source =
      (readGovernancePolicyField(snap, "min_approvals_by_risk") as
        Record<string, number> | undefined) ?? {};
    return source[risk] ?? null;
  }

  let jsonDraft: Record<string, string> = $state({});
  let jsonError: Record<string, string | null> = $state({});
  function readJsonField(key: GovernancePolicyFieldKey): string {
    if (key in jsonDraft) return jsonDraft[key];
    const source = readGovernancePolicyField(snap, key);
    return source ? JSON.stringify(source, null, 2) : "{}";
  }
  function setJsonField(key: GovernancePolicyFieldKey, raw: string): void {
    jsonDraft = { ...jsonDraft, [key]: raw };
    try {
      const parsed = raw.trim() === "" ? {} : JSON.parse(raw);
      if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
        jsonError = { ...jsonError, [key]: "Must be a JSON object." };
        return;
      }
      jsonError = { ...jsonError, [key]: null };
      policyState.setOverride(key, parsed as Record<string, unknown>);
    } catch (err) {
      jsonError = {
        ...jsonError,
        [key]: err instanceof Error ? err.message : "Invalid JSON.",
      };
    }
  }

  // Reset scratch draft when overrides are wiped by a successful save,
  // scope change, or a discard — the effective/loaded value should reflect
  // the fresh source, not the stale JSON text.
  $effect(() => {
    const _ = snap.overrides;
    void _;
    if (Object.keys(_).length === 0 && Object.keys(jsonDraft).length > 0) {
      jsonDraft = {};
      jsonError = {};
    }
  });

  const envSelector = $derived(snap.environmentId ?? "");

  function updateEnvironment(next: string): void {
    const value = next.trim() || null;
    policyState.setEnvironmentId(value);
    if (!syncEnvironmentToUrl) return;
    const url = new URL($page.url);
    if (value) url.searchParams.set("environment_id", value);
    else url.searchParams.delete("environment_id");
    void goto(`${url.pathname}${url.search}`, { replaceState: true, keepFocus: true });
  }

  async function handleSubmit(): Promise<void> {
    await policyState.submit();
  }

  // Rendering helpers for the effective policy side panel — keep formatting
  // logic close to the field metadata so the panel stays in sync.
  function formatEffective(
    policy: MigrationGovernancePolicyResponse | null,
    key: GovernancePolicyFieldKey
  ): string {
    if (!policy) return "—";
    const value = policy[key];
    if (value === null || value === undefined) return "—";
    if (typeof value === "boolean") return value ? "Yes" : "No";
    if (typeof value === "number") return String(value);
    if (Array.isArray(value)) return value.length === 0 ? "None" : value.join(", ");
    if (typeof value === "object") return JSON.stringify(value);
    return String(value);
  }

  const submitPhase = $derived(snap.submit);

  // ─── Apply-window modal state ─────────────────────────────────────────
  // Kept as page-local $state per surface map § 6: the create/edit/delete
  // flows carry their own state modules, so the page only needs to track
  // which modal (if any) is open. `apply_window_not_found` from an edit or
  // delete refreshes the list — the state module's registration on
  // apply_window events also picks up peer changes.
  let createWindowOpen = $state(false);
  let editWindowTarget: MigrationApplyWindowResponse | null = $state(null);
  let deleteWindowTarget: MigrationApplyWindowResponse | null = $state(null);

  function handleWindowCreated(window: MigrationApplyWindowResponse): void {
    policyState.replaceApplyWindow(window);
  }
  function handleWindowUpdated(window: MigrationApplyWindowResponse): void {
    policyState.replaceApplyWindow(window);
  }
  function handleWindowDeleted(windowId: string): void {
    policyState.removeApplyWindow(windowId);
  }
  function handleWindowNotFound(windowId: string): void {
    // Splice the stale row out and refresh the list so a peer's edit lands.
    policyState.removeApplyWindow(windowId);
    policyState.refresh();
  }
</script>

<div class="gov-page" class:gov-page--embedded={embedded}>
  <header class="gov-page__header">
    {#if timelineHref}
      <div class="gov-page__crumb-row">
        <a class="gov-page__crumb" href={timelineHref}>← Timeline</a>
      </div>
    {/if}
    <div class="gov-page__title-row">
      {#if embedded}
        <div class="gov-page__embedded-title">
          <span class="gov-page__conn-name">{connectionName || connectionId}</span>
          <span class="gov-page__version-pill" aria-label="Policy version">
            v{version}
          </span>
        </div>
      {:else}
        <div class="gov-page__title-block">
          <span class="gov-page__eyebrow">Governance</span>
          <h1>Migration governance</h1>
          <p class="gov-page__hint">
            Explicit policy at this scope, layered over the effective policy for
            <code>{connectionName || connectionId}</code>.
          </p>
        </div>
        <div class="gov-page__version-chip" aria-label="Policy version">
          <span class="gov-page__version-label">Version</span>
          <span class="gov-page__version-number">{version}</span>
        </div>
      {/if}
    </div>

    <div class="gov-page__scope">
      <label class="gov-page__scope-label" for="gov-page-env">Environment scope</label>
      <div class="gov-page__scope-row">
        {#if environmentChoices}
          <select
            id="gov-page-env"
            class="gov-page__scope-input"
            value={envSelector}
            onchange={(e) => updateEnvironment((e.currentTarget as HTMLSelectElement).value)}
          >
            <option value="">Workspace / connection default</option>
            {#each environmentChoices as env (env.id)}
              <option value={env.id}>{env.name} · order {env.promotion_order}</option>
            {/each}
          </select>
          {#if onCreateEnvironment}
            <button type="button" class="gov-page__scope-new" onclick={onCreateEnvironment}>
              New environment
            </button>
          {/if}
        {:else}
          <input
            id="gov-page-env"
            class="gov-page__scope-input"
            type="text"
            placeholder="workspace / connection default (leave blank)"
            value={envSelector}
            onchange={(e) => updateEnvironment((e.currentTarget as HTMLInputElement).value)}
          />
        {/if}
        <span class="gov-page__scope-hint">
          Pick an environment to view or edit an env-specific override.
        </span>
      </div>
    </div>

    {#if snap.refreshing}
      <span class="gov-page__refreshing" aria-live="polite">Refreshing…</span>
    {/if}

    {#if snap.policy.status === "error" && snap.policy.failureType === "insufficient_role"}
      <div class="gov-page__banner gov-page__banner--error" role="alert">
        You don't have permission to view or edit governance policy on this connection.
      </div>
    {:else if snap.policy.status === "error"}
      <div class="gov-page__banner gov-page__banner--error" role="alert">
        Failed to load governance policy: {snap.policy.message}
      </div>
    {/if}

    {#if isReadOnlyConnection}
      <div class="gov-page__banner gov-page__banner--warning" role="status">
        This connection is read-only. Governance edits are disabled.
      </div>
    {/if}
  </header>

  <div class="gov-page__grid">
    <section class="gov-page__form-panel" aria-label="Explicit policy at this scope">
      <div class="gov-page__form-head">
        <h2>Explicit policy</h2>
        <p>
          Fields marked <strong>Set here</strong> live at this scope. Muted fields inherit from the
          effective policy on the right — click
          <strong>Set here</strong> to override one.
        </p>
      </div>

      {#if snap.policy.status === "loading" || snap.loading}
        <div class="gov-page__skeleton" aria-hidden="true">
          {#each Array(6) as _, i (i)}
            <div class="gov-page__skeleton-row"></div>
          {/each}
        </div>
      {:else if loaded}
        <ul class="gov-page__field-list">
          {#each FIELD_META as field (field.key)}
            {@const explicit = isGovernancePolicyFieldExplicit(snap, field.key)}
            {@const value = readGovernancePolicyField(snap, field.key)}
            <li
              class="gov-page__field"
              class:gov-page__field--inherited={!explicit}
              class:gov-page__field--overridden={snap.overrides[field.key] !== undefined}
            >
              <div class="gov-page__field-head">
                <label class="gov-page__field-label" for={`gov-field-${field.key}`}>
                  {field.label}
                </label>
                <div class="gov-page__field-chips">
                  {#if snap.overrides[field.key] !== undefined}
                    <span class="gov-page__chip gov-page__chip--pending">Pending edit</span>
                  {/if}
                  {#if explicit}
                    <span class="gov-page__chip gov-page__chip--explicit">Set here</span>
                  {:else}
                    <button
                      type="button"
                      class="gov-page__chip gov-page__chip--action"
                      disabled={isReadOnlyConnection}
                      onclick={() => {
                        const seed = readGovernancePolicyField(snap, field.key);
                        if (seed !== undefined) policyState.setOverride(field.key, seed as never);
                      }}
                    >
                      Set here
                    </button>
                    <span class="gov-page__chip gov-page__chip--inherited">Inherited</span>
                  {/if}
                </div>
              </div>
              <p class="gov-page__field-hint">{field.hint}</p>

              {#if field.kind === "risk-level-set"}
                <div
                  class="gov-page__pillset"
                  role="group"
                  aria-labelledby={`gov-field-${field.key}`}
                >
                  {#each GOVERNANCE_POLICY_RISK_LEVELS as level (level)}
                    {@const arr = (value as MigrationApprovalPolicyRiskLevel[] | undefined) ?? []}
                    <button
                      type="button"
                      class="gov-page__pill"
                      class:gov-page__pill--on={arr.includes(level)}
                      disabled={isReadOnlyConnection}
                      onclick={() => toggleRiskLevel(field.key, level)}
                    >
                      {formatRiskLevel(level)}
                    </button>
                  {/each}
                </div>
              {:else if field.kind === "role-set"}
                <div
                  class="gov-page__pillset"
                  role="group"
                  aria-labelledby={`gov-field-${field.key}`}
                >
                  {#each ROLE_CHOICES as role (role)}
                    {@const arr = (value as string[] | undefined) ?? []}
                    <button
                      type="button"
                      class="gov-page__pill"
                      class:gov-page__pill--on={arr.includes(role)}
                      disabled={isReadOnlyConnection}
                      onclick={() => toggleRole(field.key, role)}
                    >
                      {role}
                    </button>
                  {/each}
                </div>
                {#if snap.fieldErrors[field.key]}
                  <span class="gov-page__field-error" role="alert"
                    >{snap.fieldErrors[field.key]}</span
                  >
                {/if}
              {:else if field.kind === "boolean"}
                <label class="gov-page__toggle">
                  <input
                    id={`gov-field-${field.key}`}
                    type="checkbox"
                    checked={(value as boolean | undefined) === true}
                    disabled={isReadOnlyConnection}
                    onchange={(e) =>
                      setBoolean(field.key, (e.currentTarget as HTMLInputElement).checked)}
                  />
                  <span>{value ? "Enabled" : "Disabled"}</span>
                </label>
              {:else if field.kind === "number-nullable"}
                <input
                  id={`gov-field-${field.key}`}
                  class="gov-page__input"
                  type="number"
                  min={field.min ?? 0}
                  max={field.max}
                  step="1"
                  value={value ?? ""}
                  disabled={isReadOnlyConnection}
                  oninput={(e) =>
                    setNumberNullable(field.key, (e.currentTarget as HTMLInputElement).value)}
                />
                {#if snap.fieldErrors[field.key]}
                  <span class="gov-page__field-error" role="alert"
                    >{snap.fieldErrors[field.key]}</span
                  >
                {/if}
              {:else if field.kind === "min-approvals"}
                <div class="gov-page__min-approvals">
                  {#each GOVERNANCE_POLICY_RISK_LEVELS as risk (risk)}
                    <label class="gov-page__min-approvals-cell">
                      <span>{formatRiskLevel(risk)}</span>
                      <input
                        class="gov-page__input gov-page__input--narrow"
                        type="number"
                        min="0"
                        max="10"
                        step="1"
                        value={readMinApprovalsForRisk(risk) ?? ""}
                        placeholder="—"
                        disabled={isReadOnlyConnection}
                        oninput={(e) =>
                          setMinApprovals(risk, (e.currentTarget as HTMLInputElement).value)}
                      />
                    </label>
                  {/each}
                </div>
                {#if snap.fieldErrors.min_approvals_by_risk}
                  <span class="gov-page__field-error" role="alert"
                    >{snap.fieldErrors.min_approvals_by_risk}</span
                  >
                {/if}
              {:else if field.kind === "json"}
                <textarea
                  id={`gov-field-${field.key}`}
                  class="gov-page__textarea"
                  rows="4"
                  spellcheck="false"
                  value={readJsonField(field.key)}
                  disabled={isReadOnlyConnection}
                  oninput={(e) =>
                    setJsonField(field.key, (e.currentTarget as HTMLTextAreaElement).value)}
                ></textarea>
                {#if jsonError[field.key]}
                  <span class="gov-page__field-error" role="alert">{jsonError[field.key]}</span>
                {/if}
              {/if}

              {#if snap.overrides[field.key] !== undefined}
                <button
                  type="button"
                  class="gov-page__revert"
                  disabled={isReadOnlyConnection}
                  onclick={() => policyState.setOverride(field.key, undefined)}
                >
                  Revert to inherit
                </button>
              {/if}
            </li>
          {/each}
        </ul>

        <footer class="gov-page__form-footer">
          {#if submitPhase.kind === "error"}
            <div class="gov-page__banner gov-page__banner--error" role="alert">
              <strong
                >{submitPhase.failureType === "governance_policy_malformed"
                  ? "Policy malformed"
                  : "Save failed"}:</strong
              >
              {typeof submitPhase.failure.error.detail === "string"
                ? submitPhase.failure.error.detail
                : submitPhase.failure.error.error}
            </div>
          {/if}
          {#if submitPhase.kind === "success"}
            <div class="gov-page__banner gov-page__banner--success" role="status">
              Saved. Policy is now version {submitPhase.policy.version}.
            </div>
          {/if}
          <div class="gov-page__form-buttons">
            <button
              type="button"
              class="btn btn-ghost"
              disabled={Object.keys(snap.overrides).length === 0 ||
                submitPhase.kind === "submitting"}
              onclick={() => policyState.discardOverrides()}
            >
              Discard changes
            </button>
            <button
              type="button"
              class="btn btn-primary"
              disabled={!policyState.canSubmit || isReadOnlyConnection}
              onclick={handleSubmit}
            >
              {submitPhase.kind === "submitting" ? "Saving…" : "Save policy"}
            </button>
          </div>
        </footer>
      {/if}
    </section>

    <aside class="gov-page__effective-panel" aria-label="Effective policy">
      <div class="gov-page__effective-head">
        <h2>Effective policy</h2>
        <p>
          What the platform enforces right now after layering workspace, connection, and environment
          overrides.
        </p>
      </div>
      {#if effective}
        <dl class="gov-page__effective-list">
          {#each FIELD_META as field (field.key)}
            <div class="gov-page__effective-row">
              <dt>{field.label}</dt>
              <dd>{formatEffective(effective, field.key)}</dd>
            </div>
          {/each}
        </dl>
      {:else if snap.policy.status === "loading" || snap.loading}
        <p class="gov-page__effective-status">Loading effective policy…</p>
      {:else}
        <p class="gov-page__effective-status">No effective policy available.</p>
      {/if}
    </aside>

    <section class="gov-page__windows-panel" aria-label="Apply windows">
      <div class="gov-page__windows-head">
        <div class="gov-page__windows-head-row">
          <h2>Apply windows</h2>
          <button
            type="button"
            class="btn btn-primary btn--sm"
            disabled={isReadOnlyConnection || snap.windows.status !== "loaded"}
            onclick={() => (createWindowOpen = true)}
          >
            New window
          </button>
        </div>
        <p>Time windows within which risky migrations are permitted.</p>
      </div>
      {#if snap.windows.status === "loading"}
        <div class="gov-page__skeleton" aria-hidden="true">
          {#each Array(2) as _, i (i)}
            <div class="gov-page__skeleton-row gov-page__skeleton-row--short"></div>
          {/each}
        </div>
      {:else if snap.windows.status === "error"}
        <p class="gov-page__windows-status gov-page__windows-status--error">
          Failed to load apply windows: {snap.windows.message}
        </p>
      {:else if snap.windows.status === "loaded" && snap.windows.items.length === 0}
        <div class="gov-page__windows-empty">
          <p class="gov-page__windows-status">
            No apply windows configured. Risky migrations may apply at any time allowed by the
            active governance policy.
          </p>
          {#if !isReadOnlyConnection}
            <button type="button" class="btn btn-primary" onclick={() => (createWindowOpen = true)}>
              Create first window
            </button>
          {/if}
        </div>
      {:else if snap.windows.status === "loaded"}
        <ul class="gov-page__windows-list">
          {#each snap.windows.items as w (w.id)}
            <li class="gov-page__window">
              <div class="gov-page__window-head">
                <span class="gov-page__window-name">{w.name}</span>
                <span class="gov-page__window-badge" data-active={w.is_active}>
                  {w.is_active ? "Active" : "Inactive"}
                </span>
                <div class="gov-page__window-actions">
                  <button
                    type="button"
                    class="gov-page__window-action"
                    disabled={isReadOnlyConnection}
                    onclick={() => (editWindowTarget = w)}
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    class="gov-page__window-action gov-page__window-action--danger"
                    disabled={isReadOnlyConnection}
                    onclick={() => (deleteWindowTarget = w)}
                  >
                    Delete
                  </button>
                </div>
              </div>
              <div class="gov-page__window-meta">
                <span>{w.timezone}</span>
                <span>{w.start_time}–{w.end_time}</span>
                <span>{w.days_of_week.map((d) => "MTWTFSS"[d] ?? String(d)).join("")}</span>
                {#if w.applies_to_risk_levels.length > 0}
                  <span>{w.applies_to_risk_levels.join(", ")}</span>
                {/if}
              </div>
            </li>
          {/each}
        </ul>
      {/if}
    </section>
  </div>
</div>

{#if submitPhase.kind === "version_mismatch"}
  <MigrationGovernanceVersionMismatchModal
    localVersion={snap.expectedVersion}
    reason={typeof submitPhase.failure.error.detail === "object" &&
    submitPhase.failure.error.detail !== null &&
    "message" in submitPhase.failure.error.detail &&
    typeof (submitPhase.failure.error.detail as { message?: unknown }).message === "string"
      ? (submitPhase.failure.error.detail as { message: string }).message
      : null}
    attemptedJson={policyState.formatAttemptedForClipboard()}
    onReload={() => policyState.reloadAfterMismatch()}
    onDiscard={() => policyState.discardAfterMismatch()}
    onClose={() => policyState.discardAfterMismatch()}
  />
{/if}

{#if createWindowOpen}
  <MigrationApplyWindowCreateModal
    {connectionId}
    fetch={async (id, body, signal) => {
      const result = await api.engine.migrations.createApplyWindow(id, body);
      if (signal.aborted) throw new DOMException("aborted", "AbortError");
      return result;
    }}
    classifyFailure={(f) => api.engine.migrations.classifyFailure(f)}
    onSuccess={handleWindowCreated}
    onClose={() => (createWindowOpen = false)}
  />
{/if}

{#if editWindowTarget}
  {@const target = editWindowTarget}
  {#key target.id}
    <MigrationApplyWindowEditModal
      {connectionId}
      window={target}
      fetch={async (id, windowId, body, signal) => {
        const result = await api.engine.migrations.updateApplyWindow(id, windowId, body);
        if (signal.aborted) throw new DOMException("aborted", "AbortError");
        return result;
      }}
      classifyFailure={(f) => api.engine.migrations.classifyFailure(f)}
      onSuccess={(w) => {
        handleWindowUpdated(w);
        editWindowTarget = null;
      }}
      onNotFound={(id) => {
        handleWindowNotFound(id);
        editWindowTarget = null;
      }}
      onClose={() => (editWindowTarget = null)}
    />
  {/key}
{/if}

{#if deleteWindowTarget}
  {@const target = deleteWindowTarget}
  {#key target.id}
    <MigrationApplyWindowDeleteModal
      {connectionId}
      window={target}
      fetch={async (id, windowId, body, signal) => {
        const result = await api.engine.migrations.deleteApplyWindow(id, windowId, body);
        if (signal.aborted) throw new DOMException("aborted", "AbortError");
        return result;
      }}
      classifyFailure={(f) => api.engine.migrations.classifyFailure(f)}
      onSuccess={(id) => {
        handleWindowDeleted(id);
        deleteWindowTarget = null;
      }}
      onNotFound={(id) => {
        handleWindowNotFound(id);
        deleteWindowTarget = null;
      }}
      onClose={() => (deleteWindowTarget = null)}
    />
  {/key}
{/if}

<style>
  .gov-page {
    max-width: 1280px;
    margin: 0 auto;
    padding: 1.25rem 1.5rem 3rem;
    display: grid;
    gap: 1.25rem;
    color: var(--text-primary);
  }
  .gov-page--embedded {
    max-width: none;
    margin: 0;
    padding: 0;
    gap: 1rem;
  }
  .gov-page__crumb-row {
    display: flex;
    gap: 0.5rem;
  }
  .gov-page__crumb {
    color: var(--text-muted);
    text-decoration: none;
    font-size: 0.75rem;
  }
  .gov-page__crumb:hover {
    color: var(--text-primary);
    text-decoration: underline;
  }
  .gov-page__title-row {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    gap: 1rem;
    flex-wrap: wrap;
  }
  .gov-page__eyebrow {
    display: inline-block;
    font-size: 0.6875rem;
    font-weight: 700;
    letter-spacing: 0.12em;
    text-transform: uppercase;
    color: var(--brand, var(--text-muted));
  }
  .gov-page__title-block h1 {
    margin: 0.125rem 0 0.25rem;
    font-size: 1.5rem;
    font-weight: 700;
    letter-spacing: -0.02em;
  }
  .gov-page__hint {
    margin: 0;
    color: var(--text-secondary);
    font-size: 0.875rem;
  }
  .gov-page__hint code {
    background: var(--surface-subtle);
    padding: 1px 5px;
    border-radius: 4px;
    font-family: var(--font-mono);
    font-size: 0.75rem;
  }
  .gov-page__version-chip {
    display: inline-flex;
    align-items: baseline;
    gap: 0.375rem;
    padding: 0.5rem 0.75rem;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    border-radius: 999px;
    font-variant-numeric: tabular-nums;
  }
  .gov-page__version-label {
    font-size: 0.6875rem;
    text-transform: uppercase;
    letter-spacing: 0.1em;
    color: var(--text-muted);
    font-weight: 600;
  }
  .gov-page__version-number {
    font-size: 1rem;
    font-weight: 700;
    color: var(--text-primary);
  }
  .gov-page__embedded-title {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    flex-wrap: wrap;
  }
  .gov-page__conn-name {
    font-size: 0.9375rem;
    font-weight: 600;
    color: var(--text-primary);
  }
  .gov-page__version-pill {
    display: inline-flex;
    padding: 2px 8px;
    border-radius: 999px;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    font-size: 0.6875rem;
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
  }
  .gov-page__scope {
    display: grid;
    gap: 0.375rem;
  }
  .gov-page__scope-label {
    font-size: 0.6875rem;
    text-transform: uppercase;
    letter-spacing: 0.1em;
    font-weight: 600;
    color: var(--text-muted);
  }
  .gov-page__scope-row {
    display: flex;
    gap: 0.5rem;
    align-items: center;
    flex-wrap: wrap;
  }
  .gov-page__scope-input {
    font: inherit;
    padding: 0.375rem 0.5rem;
    border: 1px solid var(--border);
    background: var(--surface);
    color: var(--text-primary);
    border-radius: 6px;
    min-width: 20rem;
    font-family: var(--font-mono);
    font-size: 0.8125rem;
  }
  .gov-page__scope-hint {
    font-size: 0.75rem;
    color: var(--text-muted);
  }
  .gov-page__scope-new {
    font: inherit;
    font-size: 0.8125rem;
    font-weight: 500;
    padding: 0.375rem 0.75rem;
    border: 1px solid var(--border);
    background: var(--surface);
    color: var(--text-secondary);
    border-radius: 6px;
    cursor: pointer;
    white-space: nowrap;
  }
  .gov-page__scope-new:hover {
    color: var(--text-primary);
    border-color: var(--border-strong);
  }
  .gov-page__refreshing {
    font-size: 0.75rem;
    color: var(--text-muted);
  }
  .gov-page__banner {
    padding: 0.625rem 0.875rem;
    border-radius: 8px;
    border: 1px solid var(--border);
    font-size: 0.8125rem;
    background: var(--surface);
    color: var(--text-primary);
  }
  .gov-page__banner strong {
    color: inherit;
    margin-right: 0.25rem;
  }
  .gov-page__banner--warning {
    background: color-mix(in oklab, var(--warning) 8%, var(--surface));
    border-color: color-mix(in oklab, var(--warning) 40%, transparent);
    color: var(--warning);
  }
  .gov-page__banner--error {
    background: color-mix(in oklab, var(--error) 8%, var(--surface));
    border-color: color-mix(in oklab, var(--error) 40%, transparent);
    color: var(--error);
  }
  .gov-page__banner--success {
    background: color-mix(in oklab, var(--success) 8%, var(--surface));
    border-color: color-mix(in oklab, var(--success) 40%, transparent);
    color: var(--success);
  }
  .gov-page__grid {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 1rem;
  }
  @media (min-width: 1024px) {
    .gov-page__grid {
      grid-template-columns: minmax(0, 2fr) minmax(280px, 1fr);
      grid-template-areas:
        "form effective"
        "windows effective";
    }
    .gov-page__form-panel {
      grid-area: form;
    }
    .gov-page__effective-panel {
      grid-area: effective;
      align-self: start;
      position: sticky;
      top: 1rem;
    }
    .gov-page__windows-panel {
      grid-area: windows;
    }
  }
  .gov-page__form-panel,
  .gov-page__effective-panel,
  .gov-page__windows-panel {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg, 12px);
    padding: 1rem 1.125rem;
  }
  .gov-page__form-head,
  .gov-page__effective-head,
  .gov-page__windows-head {
    margin-bottom: 0.75rem;
  }
  .gov-page__form-head h2,
  .gov-page__effective-head h2,
  .gov-page__windows-head h2 {
    margin: 0 0 0.25rem;
    font-size: 0.9375rem;
    font-weight: 600;
    letter-spacing: -0.01em;
  }
  .gov-page__form-head p,
  .gov-page__effective-head p,
  .gov-page__windows-head p {
    margin: 0;
    color: var(--text-secondary);
    font-size: 0.75rem;
    line-height: 1.5;
  }
  .gov-page__field-list {
    list-style: none;
    padding: 0;
    margin: 0.5rem 0;
    display: grid;
    gap: 0.75rem;
  }
  .gov-page__field {
    padding: 0.75rem 0.875rem;
    border: 1px solid var(--border);
    border-radius: 8px;
    background: var(--surface);
    display: grid;
    gap: 0.5rem;
  }
  .gov-page__field--inherited {
    background: var(--surface-subtle);
  }
  .gov-page__field--overridden {
    border-color: color-mix(in oklab, var(--brand, #6366f1) 45%, transparent);
    box-shadow: 0 0 0 1px color-mix(in oklab, var(--brand, #6366f1) 15%, transparent);
  }
  .gov-page__field-head {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    gap: 0.5rem;
    flex-wrap: wrap;
  }
  .gov-page__field-label {
    font-size: 0.8125rem;
    font-weight: 600;
    color: var(--text-primary);
  }
  .gov-page__field--inherited .gov-page__field-label {
    color: var(--text-muted);
  }
  .gov-page__field-chips {
    display: inline-flex;
    gap: 0.25rem;
    align-items: center;
    flex-wrap: wrap;
  }
  .gov-page__chip {
    display: inline-flex;
    align-items: center;
    padding: 2px 8px;
    font-size: 0.625rem;
    font-weight: 600;
    letter-spacing: 0.05em;
    text-transform: uppercase;
    border-radius: 999px;
    border: 1px solid var(--border);
    background: var(--surface);
    color: var(--text-muted);
  }
  .gov-page__chip--explicit {
    color: var(--brand, #6366f1);
    border-color: color-mix(in oklab, var(--brand, #6366f1) 40%, transparent);
    background: color-mix(in oklab, var(--brand, #6366f1) 8%, var(--surface));
  }
  .gov-page__chip--inherited {
    color: var(--text-muted);
  }
  .gov-page__chip--pending {
    color: var(--warning);
    border-color: color-mix(in oklab, var(--warning) 40%, transparent);
    background: color-mix(in oklab, var(--warning) 8%, var(--surface));
  }
  .gov-page__chip--action {
    cursor: pointer;
    color: var(--brand, #6366f1);
    border-color: color-mix(in oklab, var(--brand, #6366f1) 40%, transparent);
  }
  .gov-page__chip--action:hover:not(:disabled) {
    background: color-mix(in oklab, var(--brand, #6366f1) 12%, var(--surface));
  }
  .gov-page__chip--action:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
  .gov-page__field-hint {
    margin: 0;
    color: var(--text-muted);
    font-size: 0.7rem;
    line-height: 1.45;
  }
  .gov-page__pillset {
    display: flex;
    gap: 0.375rem;
    flex-wrap: wrap;
  }
  .gov-page__pill {
    padding: 0.25rem 0.625rem;
    font-size: 0.75rem;
    font-weight: 500;
    border-radius: 6px;
    border: 1px solid var(--border);
    background: var(--surface);
    color: var(--text-secondary);
    cursor: pointer;
    font-family: inherit;
  }
  .gov-page__pill:hover:not(:disabled) {
    color: var(--text-primary);
    border-color: var(--border-strong);
  }
  .gov-page__pill--on {
    background: color-mix(in oklab, var(--brand, #6366f1) 12%, var(--surface));
    border-color: color-mix(in oklab, var(--brand, #6366f1) 50%, transparent);
    color: var(--brand, #6366f1);
  }
  .gov-page__pill:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
  .gov-page__toggle {
    display: inline-flex;
    align-items: center;
    gap: 0.5rem;
    font-size: 0.8125rem;
    color: var(--text-secondary);
  }
  .gov-page__input,
  .gov-page__textarea {
    font: inherit;
    padding: 0.375rem 0.5rem;
    border: 1px solid var(--border);
    background: var(--surface);
    color: var(--text-primary);
    border-radius: 6px;
  }
  .gov-page__input--narrow {
    width: 5rem;
    text-align: right;
    font-variant-numeric: tabular-nums;
  }
  .gov-page__input:focus,
  .gov-page__textarea:focus {
    outline: 2px solid var(--brand, #6366f1);
    outline-offset: -1px;
  }
  .gov-page__textarea {
    font-family: var(--font-mono);
    font-size: 0.75rem;
    resize: vertical;
  }
  .gov-page__field-error {
    font-size: 0.7rem;
    color: var(--error);
  }
  .gov-page__min-approvals {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(140px, 1fr));
    gap: 0.5rem;
  }
  .gov-page__min-approvals-cell {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
    padding: 0.25rem 0.5rem;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    border-radius: 6px;
    font-size: 0.75rem;
    color: var(--text-secondary);
  }
  .gov-page__revert {
    justify-self: start;
    background: transparent;
    border: none;
    color: var(--text-muted);
    font-size: 0.7rem;
    padding: 0;
    cursor: pointer;
    text-decoration: underline;
  }
  .gov-page__revert:hover:not(:disabled) {
    color: var(--text-primary);
  }
  .gov-page__form-footer {
    margin-top: 1rem;
    display: grid;
    gap: 0.5rem;
  }
  .gov-page__form-buttons {
    display: flex;
    justify-content: flex-end;
    gap: 0.5rem;
  }
  .gov-page__skeleton {
    display: grid;
    gap: 0.5rem;
    padding: 0.25rem;
  }
  .gov-page__skeleton-row {
    height: 60px;
    border-radius: 8px;
    background: linear-gradient(
      90deg,
      var(--surface-subtle) 0%,
      var(--border) 50%,
      var(--surface-subtle) 100%
    );
    background-size: 200% 100%;
    animation: gov-skeleton 1.4s infinite;
  }
  .gov-page__skeleton-row--short {
    height: 36px;
  }
  @keyframes gov-skeleton {
    0% {
      background-position: 200% 0;
    }
    100% {
      background-position: -200% 0;
    }
  }
  .gov-page__effective-list {
    margin: 0;
    display: grid;
    gap: 0.375rem;
  }
  .gov-page__effective-row {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    gap: 0.5rem;
    padding: 0.375rem 0.5rem;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    border-radius: 6px;
    font-size: 0.75rem;
  }
  .gov-page__effective-row dt {
    color: var(--text-muted);
    font-weight: 500;
  }
  .gov-page__effective-row dd {
    margin: 0;
    color: var(--text-primary);
    font-variant-numeric: tabular-nums;
    text-align: right;
    overflow-wrap: anywhere;
  }
  .gov-page__effective-status {
    margin: 0.5rem 0 0;
    font-size: 0.8125rem;
    color: var(--text-secondary);
  }
  .gov-page__windows-list {
    list-style: none;
    padding: 0;
    margin: 0;
    display: grid;
    gap: 0.5rem;
  }
  .gov-page__window {
    padding: 0.5rem 0.625rem;
    border: 1px solid var(--border);
    border-radius: 8px;
    background: var(--surface-subtle);
  }
  .gov-page__window-head {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 0.5rem;
    flex-wrap: wrap;
  }
  .gov-page__window-name {
    font-weight: 600;
    color: var(--text-primary);
    font-size: 0.8125rem;
    flex: 1;
    min-width: 0;
  }
  .gov-page__window-actions {
    display: inline-flex;
    gap: 0.25rem;
  }
  .gov-page__window-action {
    background: var(--surface);
    border: 1px solid var(--border);
    color: var(--text-secondary);
    padding: 2px 8px;
    font-size: 0.7rem;
    border-radius: 6px;
    cursor: pointer;
    font-family: inherit;
  }
  .gov-page__window-action:hover:not(:disabled) {
    color: var(--text-primary);
    border-color: var(--border-strong);
  }
  .gov-page__window-action--danger:hover:not(:disabled) {
    color: var(--error);
    border-color: color-mix(in oklab, var(--error) 40%, transparent);
  }
  .gov-page__window-action:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
  .gov-page__window-badge {
    font-size: 0.625rem;
    padding: 1px 6px;
    border-radius: 999px;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    background: var(--surface);
    border: 1px solid var(--border);
    color: var(--text-muted);
  }
  .gov-page__windows-empty {
    display: grid;
    gap: 0.5rem;
    padding: 0.5rem 0;
  }
  .gov-page__windows-head-row {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 0.5rem;
    flex-wrap: wrap;
  }
  .btn--sm {
    padding: 0.25rem 0.625rem;
    font-size: 0.75rem;
  }
  .gov-page__window-badge[data-active="true"] {
    color: var(--success);
    border-color: color-mix(in oklab, var(--success) 40%, transparent);
    background: color-mix(in oklab, var(--success) 8%, var(--surface));
  }
  .gov-page__window-meta {
    margin-top: 0.25rem;
    display: flex;
    flex-wrap: wrap;
    gap: 0.75rem;
    font-size: 0.7rem;
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
    font-family: var(--font-mono);
  }
  .gov-page__windows-status {
    margin: 0;
    color: var(--text-secondary);
    font-size: 0.8125rem;
  }
  .gov-page__windows-status--error {
    color: var(--error);
  }
</style>
