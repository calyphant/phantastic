<script lang="ts">
  import { page } from "$app/stores";
  import { onDestroy } from "svelte";
  import { SvelteMap } from "svelte/reactivity";
  import { createCalyphantApi } from "$lib/api";
  import type {
    ConnectionResponse,
    MigrationEventResponse,
    MigrationForceAuditResponse,
    MigrationPaginatedList,
  } from "$lib/api/types";
  import { readAccessToken } from "$lib/utils/auth-cookies";
  import MigrationRetentionUpdateModal from "$lib/components/migrations/MigrationRetentionUpdateModal.svelte";

  const api = createCalyphantApi({
    getAccessToken: () => readAccessToken(),
  });

  const conn = $derived($page.data?.connection as ConnectionResponse | undefined);
  const connId = $derived($page.data?.connectionId as string);
  const slug = $derived($page.data?.workspaceSlug as string);
  const timelineHref = $derived(`/w/${slug}/connections/${connId}/migrations`);

  type Tab = "audits" | "events";
  let tab: Tab = $state("audits");

  // Force-apply audits state — page-local $state per surface map § 6
  // ("audit page … page-local $state + MigrationsApi is enough").
  interface AuditFilters {
    migrationId: string;
    riskLevel: string;
    forcedBy: string;
  }
  let auditFilters = $state<AuditFilters>({ migrationId: "", riskLevel: "", forcedBy: "" });
  let audits = $state<MigrationForceAuditResponse[]>([]);
  let auditsLoading = $state(true);
  let auditsError = $state<{ code: string; message: string } | null>(null);
  let auditsTotal = $state(0);
  let auditsController: AbortController | null = null;

  interface EventFilters {
    migrationId: string;
    eventType: string;
    actorId: string;
  }
  let eventFilters = $state<EventFilters>({ migrationId: "", eventType: "", actorId: "" });
  let events = $state<MigrationEventResponse[]>([]);
  let eventsLoading = $state(true);
  let eventsError = $state<{ code: string; message: string } | null>(null);
  let eventsTotal = $state(0);
  let eventsController: AbortController | null = null;

  // Retention hold overlay: audits/events endpoints do not carry
  // `retention_hold`/`retained_until` fields (§ 2 of the surface map notes
  // that retention state is edited via a separate endpoint that returns
  // the current state). We remember the latest known state per record so
  // the row updates in place after a modal saves without refetching the
  // full list.
  const retentionOverlay = new SvelteMap<
    string,
    { retention_hold: boolean; retained_until: string | null }
  >();

  interface RetentionTarget {
    kind: "audit" | "event";
    id: string;
    retentionHold: boolean;
    retainedUntil: string | null;
  }
  let retentionTarget: RetentionTarget | null = $state(null);

  // Retention writes are admin-gated by the backend; the button stays
  // enabled here so a viewer can trigger the 403 and see the reason,
  // rather than the UI silently hiding the affordance.
  const canEditRetention = true;

  async function loadAudits(): Promise<void> {
    if (!connId) return;
    auditsController?.abort();
    const controller = new AbortController();
    auditsController = controller;
    auditsLoading = true;
    auditsError = null;
    const params: Record<string, unknown> = { limit: 50 };
    if (auditFilters.migrationId.trim()) params.migration_id = auditFilters.migrationId.trim();
    if (auditFilters.riskLevel.trim()) params.risk_level = auditFilters.riskLevel.trim();
    if (auditFilters.forcedBy.trim()) params.forced_by = auditFilters.forcedBy.trim();
    const result = await api.engine.migrations.listForceAudits(connId, params);
    if (controller.signal.aborted) return;
    auditsLoading = false;
    if (result.ok) {
      const list = result.data as MigrationPaginatedList<MigrationForceAuditResponse>;
      audits = list.items ?? [];
      auditsTotal = list.total ?? audits.length;
    } else {
      const detail = result.error.detail;
      auditsError = {
        code: api.engine.migrations.classifyFailure(result),
        message:
          typeof detail === "string"
            ? detail
            : ((detail as { message?: string })?.message ?? result.error.error),
      };
    }
  }

  async function loadEvents(): Promise<void> {
    if (!connId) return;
    eventsController?.abort();
    const controller = new AbortController();
    eventsController = controller;
    eventsLoading = true;
    eventsError = null;
    const params: Record<string, unknown> = { limit: 50 };
    if (eventFilters.migrationId.trim()) params.migration_id = eventFilters.migrationId.trim();
    if (eventFilters.eventType.trim()) params.event_type = eventFilters.eventType.trim();
    if (eventFilters.actorId.trim()) params.actor_id = eventFilters.actorId.trim();
    const result = await api.engine.migrations.listEvents(connId, params);
    if (controller.signal.aborted) return;
    eventsLoading = false;
    if (result.ok) {
      const list = result.data as MigrationPaginatedList<MigrationEventResponse>;
      events = list.items ?? [];
      eventsTotal = list.total ?? events.length;
    } else {
      const detail = result.error.detail;
      eventsError = {
        code: api.engine.migrations.classifyFailure(result),
        message:
          typeof detail === "string"
            ? detail
            : ((detail as { message?: string })?.message ?? result.error.error),
      };
    }
  }

  $effect(() => {
    if (tab === "audits") void loadAudits();
    else void loadEvents();
  });

  onDestroy(() => {
    auditsController?.abort();
    eventsController?.abort();
  });

  function formatTimestamp(iso: string | null): string {
    if (!iso) return "—";
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleString(undefined, {
      year: "numeric",
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  }

  function migrationHref(migrationId: string | null): string | null {
    if (!migrationId) return null;
    return `${timelineHref}/${migrationId}`;
  }

  function retentionFor(
    id: string,
    defaults: { retention_hold: boolean; retained_until: string | null }
  ) {
    return retentionOverlay.get(id) ?? defaults;
  }

  function openAuditRetention(audit: MigrationForceAuditResponse): void {
    const current = retentionOverlay.get(audit.id) ?? {
      retention_hold: false,
      retained_until: null,
    };
    retentionTarget = {
      kind: "audit",
      id: audit.id,
      retentionHold: current.retention_hold,
      retainedUntil: current.retained_until,
    };
  }

  function openEventRetention(event: MigrationEventResponse): void {
    const current = retentionOverlay.get(event.id) ?? {
      retention_hold: false,
      retained_until: null,
    };
    retentionTarget = {
      kind: "event",
      id: event.id,
      retentionHold: current.retention_hold,
      retainedUntil: current.retained_until,
    };
  }

  function handleRetentionSaved(response: {
    id: string;
    retention_hold: boolean;
    retained_until: string | null;
  }): void {
    retentionOverlay.set(response.id, {
      retention_hold: response.retention_hold,
      retained_until: response.retained_until,
    });
    retentionTarget = null;
  }

  function handleRetentionNotFound(id: string): void {
    // Drop the row locally; the modal shows the notice, and when the user
    // dismisses it, the list no longer contains the stale row.
    if (retentionTarget?.kind === "audit") audits = audits.filter((a) => a.id !== id);
    else events = events.filter((e) => e.id !== id);
  }
</script>

<svelte:head>
  <title>Audit — {conn?.name ?? "Connection"}</title>
</svelte:head>

<div class="aud-page">
  <header class="aud-page__header">
    <div class="aud-page__title-row">
      <div>
        <h1>Governance audit</h1>
        <p class="aud-page__hint">
          Force-apply history and the tamper-evident governance event log for
          <code>{conn?.name ?? connId}</code>.
          <a class="aud-page__crumb" href={timelineHref}>← Timeline</a>
        </p>
      </div>
    </div>
  </header>

  <div class="aud-page__tabs" role="tablist" aria-label="Audit tabs">
    <button
      type="button"
      role="tab"
      aria-selected={tab === "audits"}
      class="aud-page__tab"
      class:aud-page__tab--active={tab === "audits"}
      onclick={() => (tab = "audits")}
    >
      Force-apply audits
    </button>
    <button
      type="button"
      role="tab"
      aria-selected={tab === "events"}
      class="aud-page__tab"
      class:aud-page__tab--active={tab === "events"}
      onclick={() => (tab = "events")}
    >
      Governance events
    </button>
  </div>

  {#if tab === "audits"}
    <section class="aud-page__panel" aria-label="Force-apply audits">
      <div class="aud-page__filters">
        <label>
          <span>Migration id</span>
          <input
            type="text"
            value={auditFilters.migrationId}
            oninput={(e) =>
              (auditFilters.migrationId = (e.currentTarget as HTMLInputElement).value)}
          />
        </label>
        <label>
          <span>Risk level</span>
          <select
            value={auditFilters.riskLevel}
            onchange={(e) =>
              (auditFilters.riskLevel = (e.currentTarget as HTMLSelectElement).value)}
          >
            <option value="">Any</option>
            <option value="safe">Safe</option>
            <option value="normal">Normal</option>
            <option value="risky">Risky</option>
            <option value="destructive">Destructive</option>
            <option value="security_sensitive">Security-sensitive</option>
          </select>
        </label>
        <label>
          <span>Forced by (user id)</span>
          <input
            type="text"
            value={auditFilters.forcedBy}
            oninput={(e) => (auditFilters.forcedBy = (e.currentTarget as HTMLInputElement).value)}
          />
        </label>
        <button type="button" class="btn btn-secondary" onclick={() => void loadAudits()}>
          Apply filters
        </button>
      </div>

      {#if auditsError}
        <div class="aud-page__banner aud-page__banner--error" role="alert">
          {auditsError.code === "insufficient_role"
            ? "You don't have permission to view force-apply audits."
            : auditsError.message}
        </div>
      {:else if auditsLoading}
        <div class="aud-page__skeleton" aria-hidden="true">
          {#each Array(3) as _, i (i)}
            <div class="aud-page__skeleton-row"></div>
          {/each}
        </div>
      {:else if audits.length === 0}
        <div class="aud-page__empty">
          <h3>No force-apply audits</h3>
          <p>Force-applies are recorded here with reason, actor, and risk level.</p>
        </div>
      {:else}
        <ol class="aud-page__rows">
          {#each audits as audit (audit.id)}
            {@const retention = retentionFor(audit.id, {
              retention_hold: false,
              retained_until: null,
            })}
            {@const href = migrationHref(audit.migration_id)}
            <li class="aud-page__row">
              <div class="aud-page__row-head">
                <span class="aud-page__pill" data-tone="err">Force apply</span>
                {#if audit.risk_level}
                  <span class="aud-page__pill">{audit.risk_level.replace(/_/g, " ")}</span>
                {/if}
                {#if retention.retention_hold}
                  <span class="aud-page__pill" data-tone="warn">Retention hold</span>
                {/if}
                <span class="aud-page__row-when">{formatTimestamp(audit.created_at)}</span>
              </div>
              <p class="aud-page__row-body">
                Migration
                {#if href}
                  <a class="aud-page__row-link" {href}>{audit.migration_id.slice(0, 12)}…</a>
                {:else}
                  <code>{audit.migration_id.slice(0, 12)}…</code>
                {/if}
                — <span class="aud-page__row-reason">{audit.reason}</span>
              </p>
              <div class="aud-page__row-actions">
                <span class="aud-page__row-actor">
                  by {audit.forced_by ? audit.forced_by.slice(0, 8) + "…" : "(system)"}
                </span>
                <button
                  type="button"
                  class="aud-page__action"
                  disabled={!canEditRetention}
                  onclick={() => openAuditRetention(audit)}
                >
                  Update retention
                </button>
              </div>
            </li>
          {/each}
        </ol>
        <p class="aud-page__meta">Showing {audits.length} of {auditsTotal}</p>
      {/if}
    </section>
  {:else}
    <section class="aud-page__panel" aria-label="Governance events">
      <div class="aud-page__filters">
        <label>
          <span>Migration id</span>
          <input
            type="text"
            value={eventFilters.migrationId}
            oninput={(e) =>
              (eventFilters.migrationId = (e.currentTarget as HTMLInputElement).value)}
          />
        </label>
        <label>
          <span>Event type</span>
          <input
            type="text"
            placeholder="e.g. approval_request_created"
            value={eventFilters.eventType}
            oninput={(e) => (eventFilters.eventType = (e.currentTarget as HTMLInputElement).value)}
          />
        </label>
        <label>
          <span>Actor id</span>
          <input
            type="text"
            value={eventFilters.actorId}
            oninput={(e) => (eventFilters.actorId = (e.currentTarget as HTMLInputElement).value)}
          />
        </label>
        <button type="button" class="btn btn-secondary" onclick={() => void loadEvents()}>
          Apply filters
        </button>
      </div>

      {#if eventsError}
        <div class="aud-page__banner aud-page__banner--error" role="alert">
          {eventsError.code === "insufficient_role"
            ? "You don't have permission to view events."
            : eventsError.message}
        </div>
      {:else if eventsLoading}
        <div class="aud-page__skeleton" aria-hidden="true">
          {#each Array(3) as _, i (i)}
            <div class="aud-page__skeleton-row"></div>
          {/each}
        </div>
      {:else if events.length === 0}
        <div class="aud-page__empty">
          <h3>No events</h3>
          <p>The governance log is empty for these filters.</p>
        </div>
      {:else}
        <ol class="aud-page__rows">
          {#each events as event (event.id)}
            {@const retention = retentionFor(event.id, {
              retention_hold: false,
              retained_until: null,
            })}
            {@const href = migrationHref(event.migration_id)}
            <li class="aud-page__row">
              <div class="aud-page__row-head">
                <span class="aud-page__pill">{event.event_type}</span>
                {#if event.redacted_fields.length > 0}
                  <span
                    class="aud-page__pill"
                    data-tone="warn"
                    title="Redacted fields: {event.redacted_fields.join(', ')}"
                  >
                    {event.redacted_fields.length} redacted
                  </span>
                {/if}
                {#if retention.retention_hold}
                  <span class="aud-page__pill" data-tone="warn">Retention hold</span>
                {/if}
                <span class="aud-page__row-when">{formatTimestamp(event.created_at)}</span>
              </div>
              <p class="aud-page__row-body">
                {#if event.migration_id}
                  Migration
                  {#if href}
                    <a class="aud-page__row-link" {href}>{event.migration_id.slice(0, 12)}…</a>
                  {:else}
                    <code>{event.migration_id.slice(0, 12)}…</code>
                  {/if}
                  —
                {/if}
                Payload hash
                <code class="aud-page__row-hash">{event.payload_hash.slice(0, 16)}…</code>
              </p>
              <div class="aud-page__row-actions">
                <span class="aud-page__row-actor">
                  {event.actor_id ? "by " + event.actor_id.slice(0, 8) + "…" : "(system)"}
                </span>
                <button
                  type="button"
                  class="aud-page__action"
                  disabled={!canEditRetention}
                  onclick={() => openEventRetention(event)}
                >
                  Update retention
                </button>
              </div>
            </li>
          {/each}
        </ol>
        <p class="aud-page__meta">Showing {events.length} of {eventsTotal}</p>
      {/if}
    </section>
  {/if}
</div>

{#if retentionTarget}
  {@const target = retentionTarget}
  {#key `${target.kind}:${target.id}`}
    <MigrationRetentionUpdateModal
      target={target.kind}
      recordId={target.id}
      initialRetentionHold={target.retentionHold}
      initialRetainedUntil={target.retainedUntil}
      fetch={async (body, signal) => {
        const result =
          target.kind === "audit"
            ? await api.engine.migrations.updateForceAuditRetention(connId, target.id, body)
            : await api.engine.migrations.updateEventRetention(connId, target.id, body);
        if (signal.aborted) throw new DOMException("aborted", "AbortError");
        return result;
      }}
      classifyFailure={(f) => api.engine.migrations.classifyFailure(f)}
      onSuccess={handleRetentionSaved}
      onNotFound={handleRetentionNotFound}
      onClose={() => (retentionTarget = null)}
    />
  {/key}
{/if}

<style>
  .aud-page {
    display: grid;
    gap: 1rem;
    padding: 1.25rem 1.5rem 2rem;
    max-width: 1200px;
    margin: 0 auto;
    width: 100%;
  }
  .aud-page__header {
    display: grid;
    gap: 0.5rem;
  }
  .aud-page__title-row h1 {
    margin: 0;
    font-size: 1.25rem;
    font-weight: 700;
    letter-spacing: -0.01em;
  }
  .aud-page__hint {
    margin: 0.125rem 0 0;
    color: var(--text-secondary);
    font-size: 0.875rem;
  }
  .aud-page__crumb {
    margin-left: 0.5rem;
    color: var(--text-muted);
    text-decoration: none;
    font-size: 0.8125rem;
  }
  .aud-page__crumb:hover {
    color: var(--text-primary);
    text-decoration: underline;
  }
  .aud-page__banner {
    padding: 0.5rem 0.75rem;
    border-radius: var(--radius-md, 8px);
    font-size: 0.8125rem;
    border: 1px solid var(--border);
  }
  .aud-page__banner--error {
    background: color-mix(in oklab, var(--error) 8%, var(--surface));
    border-color: color-mix(in oklab, var(--error) 40%, transparent);
    color: var(--error);
  }
  .aud-page__tabs {
    display: inline-flex;
    padding: 2px;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    border-radius: 8px;
    align-self: flex-start;
  }
  .aud-page__tab {
    background: transparent;
    border: none;
    color: var(--text-muted);
    padding: 6px 12px;
    font-size: 0.8125rem;
    cursor: pointer;
    border-radius: 6px;
    font-weight: 500;
  }
  .aud-page__tab--active {
    background: var(--surface);
    color: var(--text-primary);
    box-shadow: 0 1px 0 rgba(0, 0, 0, 0.05);
  }
  .aud-page__panel {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg, 12px);
    padding: 0.75rem;
    display: grid;
    gap: 0.75rem;
  }
  .aud-page__filters {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
    gap: 0.5rem;
    align-items: end;
  }
  .aud-page__filters label {
    display: grid;
    gap: 0.25rem;
    font-size: 0.75rem;
    color: var(--text-secondary);
    font-weight: 600;
  }
  .aud-page__filters input,
  .aud-page__filters select {
    font: inherit;
    padding: 0.375rem 0.5rem;
    border: 1px solid var(--border);
    background: var(--surface);
    color: var(--text-primary);
    border-radius: 6px;
    font-weight: 400;
  }
  .aud-page__skeleton {
    display: grid;
    gap: 0.375rem;
  }
  .aud-page__skeleton-row {
    height: 60px;
    border-radius: 6px;
    background: linear-gradient(
      90deg,
      var(--surface-subtle) 0%,
      var(--border) 50%,
      var(--surface-subtle) 100%
    );
    background-size: 200% 100%;
    animation: aud-shimmer 1.4s infinite;
  }
  @keyframes aud-shimmer {
    0% {
      background-position: 200% 0;
    }
    100% {
      background-position: -200% 0;
    }
  }
  .aud-page__empty {
    padding: 2rem;
    text-align: center;
    color: var(--text-secondary);
  }
  .aud-page__empty h3 {
    margin: 0 0 0.25rem;
    color: var(--text-primary);
    font-size: 0.9375rem;
  }
  .aud-page__rows {
    list-style: none;
    padding: 0;
    margin: 0;
    display: grid;
    gap: 0.375rem;
  }
  .aud-page__row {
    padding: 0.625rem 0.75rem;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    border-radius: 8px;
    display: grid;
    gap: 0.375rem;
  }
  .aud-page__row-head {
    display: flex;
    align-items: center;
    gap: 0.375rem;
    flex-wrap: wrap;
  }
  .aud-page__pill {
    display: inline-flex;
    padding: 2px 8px;
    border-radius: 999px;
    background: var(--surface);
    border: 1px solid var(--border);
    font-size: 0.6875rem;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    color: var(--text-muted);
  }
  .aud-page__pill[data-tone="err"] {
    color: var(--error);
    border-color: color-mix(in oklab, var(--error) 40%, transparent);
    background: color-mix(in oklab, var(--error) 8%, var(--surface));
  }
  .aud-page__pill[data-tone="warn"] {
    color: var(--warning);
    border-color: color-mix(in oklab, var(--warning) 40%, transparent);
  }
  .aud-page__row-when {
    margin-left: auto;
    color: var(--text-muted);
    font-size: 0.6875rem;
    font-variant-numeric: tabular-nums;
  }
  .aud-page__row-body {
    margin: 0;
    font-size: 0.8125rem;
    color: var(--text-primary);
  }
  .aud-page__row-body code,
  .aud-page__row-hash {
    font-family: var(--font-mono, ui-monospace, monospace);
    font-size: 0.75rem;
    color: var(--text-secondary);
  }
  .aud-page__row-link {
    color: var(--brand, var(--text-primary));
    font-family: var(--font-mono, ui-monospace, monospace);
    font-size: 0.75rem;
    text-decoration: none;
  }
  .aud-page__row-link:hover {
    text-decoration: underline;
  }
  .aud-page__row-reason {
    color: var(--text-secondary);
    font-style: italic;
  }
  .aud-page__row-actions {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 0.5rem;
  }
  .aud-page__row-actor {
    font-size: 0.6875rem;
    color: var(--text-muted);
    font-family: var(--font-mono, ui-monospace, monospace);
  }
  .aud-page__action {
    background: var(--surface);
    border: 1px solid var(--border);
    color: var(--text-secondary);
    padding: 3px 8px;
    border-radius: 6px;
    font-size: 0.75rem;
    cursor: pointer;
  }
  .aud-page__action:hover:not(:disabled) {
    color: var(--text-primary);
    border-color: var(--border-strong);
  }
  .aud-page__action:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
  .aud-page__meta {
    margin: 0;
    color: var(--text-muted);
    font-size: 0.75rem;
    text-align: right;
  }
</style>
