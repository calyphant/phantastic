<script lang="ts">
  import { page } from "$app/stores";
  import { onDestroy } from "svelte";
  import { createCalyphantApi } from "$lib/api";
  import type {
    ConnectionResponse,
    MigrationNotificationDispatchResponse,
    MigrationNotificationResponse,
    MigrationNotificationStatus,
    MigrationPaginatedList,
    TeamsWorkspace,
  } from "$lib/api/types";
  import { readAccessToken } from "$lib/utils/auth-cookies";
  import { createMigrationEventRefreshDispatcher } from "$lib/stores/migrations/event-refresh-dispatcher.svelte";
  import MigrationNotificationActionModal, {
    type NotificationActionMode,
  } from "$lib/components/migrations/MigrationNotificationActionModal.svelte";

  const api = createCalyphantApi({ getAccessToken: () => readAccessToken() });

  const conn = $derived($page.data?.connection as ConnectionResponse | undefined);
  const connId = $derived($page.data?.connectionId as string);
  const slug = $derived($page.data?.workspaceSlug as string);
  const timelineHref = $derived(`/w/${slug}/connections/${connId}/migrations`);

  // Workspace-admin gate for the dispatch action, per doc § POST
  // /notifications/dispatch: "Requires admin workspace role or above."
  // Share-link guests never reach this route tree (the /w/[workspaceSlug]
  // layout requires an account access token), so "admin" here is workspace
  // membership role, not a platform-admin flag.
  const workspace = $derived($page.data?.workspace as TeamsWorkspace | undefined);
  const canDispatch = $derived(workspace?.role === "owner" || workspace?.role === "admin");

  // Page-local $state per surface map § 6 ("notificationOutboxState … page-local
  // $state + MigrationsApi is enough"). Anything larger would live in a store.

  interface Filters {
    status: "" | MigrationNotificationStatus;
    channel: string;
    migrationId: string;
    recipientUserId: string;
  }
  let filters = $state<Filters>({
    status: "",
    channel: "",
    migrationId: "",
    recipientUserId: "",
  });

  let notifications = $state<MigrationNotificationResponse[]>([]);
  let loading = $state(true);
  let error = $state<{ code: string; message: string } | null>(null);
  let total = $state(0);
  let listController: AbortController | null = null;

  // Dispatch action state (batch summary is shown as a transient banner).
  interface DispatchOutcome {
    ok: true;
    response: MigrationNotificationDispatchResponse;
  }
  interface DispatchError {
    ok: false;
    code: string;
    message: string;
  }
  let dispatchState = $state<null | DispatchOutcome | DispatchError>(null);
  let dispatching = $state(false);

  // Realtime refresh: register for the `notification_outbox_changed` kind per
  // § 4.7.1. The dispatcher's 250ms debounce is enough — no extra polling here.
  // svelte-ignore state_referenced_locally
  const initialConnId = connId;
  const dispatcher = createMigrationEventRefreshDispatcher();
  const unsubscribe = dispatcher.register({
    target: "notification_outbox",
    connectionId: initialConnId,
    handler: () => {
      void loadList();
    },
  });

  onDestroy(() => {
    unsubscribe();
    dispatcher.dispose();
    listController?.abort();
  });

  async function loadList(): Promise<void> {
    if (!connId) return;
    listController?.abort();
    const controller = new AbortController();
    listController = controller;
    loading = true;
    error = null;
    const params: Record<string, unknown> = { limit: 50 };
    if (filters.status) params.status = filters.status;
    if (filters.channel.trim()) params.channel = filters.channel.trim();
    if (filters.migrationId.trim()) params.migration_id = filters.migrationId.trim();
    if (filters.recipientUserId.trim()) params.recipient_user_id = filters.recipientUserId.trim();
    const result = await api.engine.migrations.listNotifications(connId, params);
    if (controller.signal.aborted) return;
    loading = false;
    if (result.ok) {
      const list = result.data as MigrationPaginatedList<MigrationNotificationResponse>;
      notifications = list.items ?? [];
      total = list.total ?? notifications.length;
    } else {
      const detail = result.error.detail;
      error = {
        code: api.engine.migrations.classifyFailure(result),
        message:
          typeof detail === "string"
            ? detail
            : ((detail as { message?: string })?.message ?? result.error.error),
      };
    }
  }

  $effect(() => {
    // Reload whenever connection changes; filters apply on explicit submit.
    void connId;
    void loadList();
  });

  async function runDispatch(): Promise<void> {
    if (!connId || dispatching) return;
    dispatching = true;
    dispatchState = null;
    const body: Record<string, unknown> = {};
    if (filters.channel.trim()) body.channel = filters.channel.trim();
    const result = await api.engine.migrations.dispatchNotifications(connId, body);
    dispatching = false;
    if (result.ok) {
      dispatchState = { ok: true, response: result.data };
      // The backend fires `notification_outbox_changed`, which will refresh
      // via the dispatcher; refresh eagerly here too so the summary lines up
      // with the visible list right away.
      void loadList();
    } else {
      const detail = result.error.detail;
      dispatchState = {
        ok: false,
        code: api.engine.migrations.classifyFailure(result),
        message:
          typeof detail === "string"
            ? detail
            : ((detail as { message?: string })?.message ?? result.error.error),
      };
    }
  }

  interface ActionTarget {
    mode: NotificationActionMode;
    notification: MigrationNotificationResponse;
  }
  let actionTarget = $state<ActionTarget | null>(null);

  function openAction(mode: NotificationActionMode, n: MigrationNotificationResponse): void {
    actionTarget = { mode, notification: n };
  }

  function handleActionSuccess(response: MigrationNotificationResponse): void {
    // Splice the updated row locally so the status/attempt fields refresh
    // without waiting on the realtime event.
    notifications = notifications.map((n) => (n.id === response.id ? response : n));
    actionTarget = null;
  }

  function handleActionNotFound(id: string): void {
    // The row is gone. Drop it locally; the modal shows the notice.
    notifications = notifications.filter((n) => n.id !== id);
  }

  // Per-status action visibility. `sent` and `dead_lettered` are terminal for
  // the human ops surface — sent has no controls; dead_lettered offers no
  // further action from this page.
  function canRetry(n: MigrationNotificationResponse): boolean {
    return n.status === "pending" || n.status === "failed";
  }
  function canDeadLetter(n: MigrationNotificationResponse): boolean {
    return n.status === "pending" || n.status === "failed";
  }
  function canCancel(n: MigrationNotificationResponse): boolean {
    return n.status === "pending" || n.status === "failed";
  }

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

  function relativeTime(iso: string | null): string {
    if (!iso) return "—";
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    const deltaSec = Math.round((d.getTime() - Date.now()) / 1000);
    const abs = Math.abs(deltaSec);
    const rtf = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });
    if (abs < 60) return rtf.format(deltaSec, "second");
    if (abs < 3600) return rtf.format(Math.round(deltaSec / 60), "minute");
    if (abs < 86400) return rtf.format(Math.round(deltaSec / 3600), "hour");
    return rtf.format(Math.round(deltaSec / 86400), "day");
  }

  function migrationHref(migrationId: string): string {
    return `${timelineHref}/${migrationId}`;
  }

  function statusTone(status: MigrationNotificationStatus): "ok" | "warn" | "err" | "muted" {
    switch (status) {
      case "sent":
        return "ok";
      case "failed":
        return "err";
      case "dead_lettered":
        return "err";
      case "cancelled":
        return "muted";
      case "pending":
      default:
        return "warn";
    }
  }

  function lockRemaining(n: MigrationNotificationResponse): string | null {
    if (!n.dispatch_locked_until) return null;
    const until = new Date(n.dispatch_locked_until);
    if (!Number.isFinite(until.getTime())) return null;
    if (until.getTime() < Date.now()) return null;
    return `Dispatch locked until ${formatTimestamp(n.dispatch_locked_until)}`;
  }
</script>

<svelte:head>
  <title>Notifications outbox — {conn?.name ?? "Connection"}</title>
</svelte:head>

<div class="ob-page">
  <header class="ob-page__header">
    <div>
      <h1>Notifications outbox</h1>
      <p class="ob-page__hint">
        Admin ops for migration notifications on <code>{conn?.name ?? connId}</code>. Distinct from
        the user-facing notifications inbox.
        <a class="ob-page__crumb" href={timelineHref}>← Timeline</a>
      </p>
    </div>
    <div class="ob-page__header-actions">
      {#if canDispatch}
        <button
          type="button"
          class="btn btn-primary"
          disabled={dispatching || !connId}
          onclick={() => void runDispatch()}
        >
          {dispatching ? "Dispatching…" : "Dispatch pending"}
        </button>
      {/if}
    </div>
  </header>

  {#if dispatchState}
    {#if dispatchState.ok}
      {@const r = dispatchState.response}
      <div class="ob-page__banner ob-page__banner--ok" role="status">
        Dispatch complete — <strong>{r.claimed_count}</strong> claimed,
        <strong>{r.sent_count}</strong> sent, <strong>{r.failed_count}</strong> failed,
        <strong>{r.dead_lettered_count}</strong> dead-lettered.
        <button
          type="button"
          class="ob-page__banner-close"
          aria-label="Dismiss"
          onclick={() => (dispatchState = null)}>×</button
        >
      </div>
    {:else}
      <div class="ob-page__banner ob-page__banner--error" role="alert">
        Dispatch failed:
        {dispatchState.code === "insufficient_role"
          ? "you don't have permission to dispatch."
          : dispatchState.message}
        <button
          type="button"
          class="ob-page__banner-close"
          aria-label="Dismiss"
          onclick={() => (dispatchState = null)}>×</button
        >
      </div>
    {/if}
  {/if}

  <section class="ob-page__panel" aria-label="Notification outbox">
    <div class="ob-page__filters">
      <label>
        <span>Status</span>
        <select
          value={filters.status}
          onchange={(e) =>
            (filters.status = (e.currentTarget as HTMLSelectElement).value as Filters["status"])}
        >
          <option value="">Any</option>
          <option value="pending">Pending</option>
          <option value="sent">Sent</option>
          <option value="failed">Failed</option>
          <option value="dead_lettered">Dead-lettered</option>
          <option value="cancelled">Cancelled</option>
        </select>
      </label>
      <label>
        <span>Channel</span>
        <input
          type="text"
          placeholder="e.g. email, slack"
          value={filters.channel}
          oninput={(e) => (filters.channel = (e.currentTarget as HTMLInputElement).value)}
        />
      </label>
      <label>
        <span>Migration id</span>
        <input
          type="text"
          value={filters.migrationId}
          oninput={(e) => (filters.migrationId = (e.currentTarget as HTMLInputElement).value)}
        />
      </label>
      <label>
        <span>Recipient user id</span>
        <input
          type="text"
          value={filters.recipientUserId}
          oninput={(e) => (filters.recipientUserId = (e.currentTarget as HTMLInputElement).value)}
        />
      </label>
      <button type="button" class="btn btn-secondary" onclick={() => void loadList()}>
        Apply filters
      </button>
    </div>

    {#if error}
      <div class="ob-page__banner ob-page__banner--error" role="alert">
        {error.code === "insufficient_role"
          ? "You don't have permission to view the notifications outbox."
          : error.message}
      </div>
    {:else if loading}
      <div class="ob-page__skeleton" aria-hidden="true">
        {#each Array(3) as _, i (i)}
          <div class="ob-page__skeleton-row"></div>
        {/each}
      </div>
    {:else if notifications.length === 0}
      <div class="ob-page__empty">
        <h3>No notifications</h3>
        <p>
          Nothing matches these filters. Migration events queue notifications here for dispatch.
        </p>
      </div>
    {:else}
      <ol class="ob-page__rows">
        {#each notifications as n (n.id)}
          {@const lockHint = lockRemaining(n)}
          <li class="ob-page__row">
            <div class="ob-page__row-head">
              <span class="ob-page__pill" data-tone={statusTone(n.status)}>
                {n.status.replace(/_/g, " ")}
              </span>
              <span class="ob-page__pill">{n.channel}</span>
              <span class="ob-page__pill" data-tone="muted">{n.notification_type}</span>
              {#if lockHint}
                <span class="ob-page__pill" data-tone="warn" title={lockHint}>Locked</span>
              {/if}
              <span class="ob-page__row-when">
                created {relativeTime(n.created_at)}
              </span>
            </div>
            <p class="ob-page__row-body">
              Migration
              <a class="ob-page__row-link" href={migrationHref(n.migration_id)}>
                {n.migration_id.slice(0, 12)}…
              </a>
              {#if n.recipient_user_id}
                → recipient <code>{n.recipient_user_id.slice(0, 8)}…</code>
              {:else}
                → <span class="ob-page__row-muted">no recipient</span>
              {/if}
            </p>
            <dl class="ob-page__stats">
              <div>
                <dt>Attempts</dt>
                <dd>{n.attempt_count}</dd>
              </div>
              <div>
                <dt>Next attempt</dt>
                <dd>{formatTimestamp(n.next_attempt_at)}</dd>
              </div>
              <div>
                <dt>Dispatch lock</dt>
                <dd>{n.dispatch_locked_until ? formatTimestamp(n.dispatch_locked_until) : "—"}</dd>
              </div>
              <div>
                <dt>Sent at</dt>
                <dd>{n.sent_at ? formatTimestamp(n.sent_at) : "—"}</dd>
              </div>
            </dl>
            {#if n.last_error}
              <details class="ob-page__last-error">
                <summary>Last error</summary>
                <pre>{n.last_error}</pre>
              </details>
            {/if}
            <div class="ob-page__row-actions">
              <button
                type="button"
                class="ob-page__action"
                disabled={!canRetry(n)}
                onclick={() => openAction("retry", n)}
              >
                Retry
              </button>
              <button
                type="button"
                class="ob-page__action ob-page__action--danger"
                disabled={!canDeadLetter(n)}
                onclick={() => openAction("dead_letter", n)}
              >
                Dead-letter
              </button>
              <button
                type="button"
                class="ob-page__action ob-page__action--danger"
                disabled={!canCancel(n)}
                onclick={() => openAction("cancel", n)}
              >
                Cancel
              </button>
            </div>
          </li>
        {/each}
      </ol>
      <p class="ob-page__meta">Showing {notifications.length} of {total}</p>
    {/if}
  </section>
</div>

{#if actionTarget}
  {@const target = actionTarget}
  {#key `${target.mode}:${target.notification.id}`}
    <MigrationNotificationActionModal
      mode={target.mode}
      notification={target.notification}
      fetch={async (body, signal) => {
        let result;
        if (target.mode === "retry") {
          result = await api.engine.migrations.retryNotification(
            connId,
            target.notification.id,
            body as Parameters<typeof api.engine.migrations.retryNotification>[2]
          );
        } else if (target.mode === "dead_letter") {
          result = await api.engine.migrations.deadLetterNotification(
            connId,
            target.notification.id,
            body as Parameters<typeof api.engine.migrations.deadLetterNotification>[2]
          );
        } else {
          result = await api.engine.migrations.cancelNotification(
            connId,
            target.notification.id,
            body as Parameters<typeof api.engine.migrations.cancelNotification>[2]
          );
        }
        if (signal.aborted) throw new DOMException("aborted", "AbortError");
        return result;
      }}
      classifyFailure={(f) => api.engine.migrations.classifyFailure(f)}
      onSuccess={handleActionSuccess}
      onNotFound={handleActionNotFound}
      onClose={() => (actionTarget = null)}
    />
  {/key}
{/if}

<style>
  .ob-page {
    display: grid;
    gap: 1rem;
    padding: 1.25rem 1.5rem 2rem;
    max-width: 1200px;
    margin: 0 auto;
    width: 100%;
  }
  .ob-page__header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 1rem;
    flex-wrap: wrap;
  }
  .ob-page__header h1 {
    margin: 0;
    font-size: 1.25rem;
    font-weight: 700;
    letter-spacing: -0.01em;
  }
  .ob-page__hint {
    margin: 0.125rem 0 0;
    color: var(--text-secondary);
    font-size: 0.875rem;
  }
  .ob-page__hint code {
    font-family: var(--font-mono, ui-monospace, monospace);
    font-size: 0.8125rem;
  }
  .ob-page__crumb {
    margin-left: 0.5rem;
    color: var(--text-muted);
    text-decoration: none;
    font-size: 0.8125rem;
  }
  .ob-page__crumb:hover {
    color: var(--text-primary);
    text-decoration: underline;
  }
  .ob-page__header-actions {
    display: flex;
    gap: 0.5rem;
    align-self: center;
  }
  .ob-page__banner {
    position: relative;
    padding: 0.5rem 2rem 0.5rem 0.75rem;
    border-radius: var(--radius-md, 8px);
    font-size: 0.8125rem;
    border: 1px solid var(--border);
  }
  .ob-page__banner--error {
    background: color-mix(in oklab, var(--error) 8%, var(--surface));
    border-color: color-mix(in oklab, var(--error) 40%, transparent);
    color: var(--error);
  }
  .ob-page__banner--ok {
    background: color-mix(in oklab, var(--success) 8%, var(--surface));
    border-color: color-mix(in oklab, var(--success) 40%, transparent);
    color: var(--success);
  }
  .ob-page__banner-close {
    position: absolute;
    right: 0.375rem;
    top: 50%;
    transform: translateY(-50%);
    background: transparent;
    border: none;
    color: inherit;
    font-size: 1rem;
    line-height: 1;
    cursor: pointer;
    padding: 0.125rem 0.375rem;
    border-radius: 4px;
  }
  .ob-page__banner-close:hover {
    background: color-mix(in oklab, currentColor 15%, transparent);
  }
  .ob-page__panel {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg, 12px);
    padding: 0.75rem;
    display: grid;
    gap: 0.75rem;
  }
  .ob-page__filters {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
    gap: 0.5rem;
    align-items: end;
  }
  .ob-page__filters label {
    display: grid;
    gap: 0.25rem;
    font-size: 0.75rem;
    color: var(--text-secondary);
    font-weight: 600;
  }
  .ob-page__filters input,
  .ob-page__filters select {
    font: inherit;
    padding: 0.375rem 0.5rem;
    border: 1px solid var(--border);
    background: var(--surface);
    color: var(--text-primary);
    border-radius: 6px;
    font-weight: 400;
  }
  .ob-page__skeleton {
    display: grid;
    gap: 0.375rem;
  }
  .ob-page__skeleton-row {
    height: 90px;
    border-radius: 6px;
    background: linear-gradient(
      90deg,
      var(--surface-subtle) 0%,
      var(--border) 50%,
      var(--surface-subtle) 100%
    );
    background-size: 200% 100%;
    animation: ob-shimmer 1.4s infinite;
  }
  @keyframes ob-shimmer {
    0% {
      background-position: 200% 0;
    }
    100% {
      background-position: -200% 0;
    }
  }
  .ob-page__empty {
    padding: 2rem;
    text-align: center;
    color: var(--text-secondary);
  }
  .ob-page__empty h3 {
    margin: 0 0 0.25rem;
    color: var(--text-primary);
    font-size: 0.9375rem;
  }
  .ob-page__rows {
    list-style: none;
    padding: 0;
    margin: 0;
    display: grid;
    gap: 0.5rem;
  }
  .ob-page__row {
    padding: 0.75rem 0.875rem;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    border-radius: 8px;
    display: grid;
    gap: 0.5rem;
  }
  .ob-page__row-head {
    display: flex;
    align-items: center;
    gap: 0.375rem;
    flex-wrap: wrap;
  }
  .ob-page__pill {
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
  .ob-page__pill[data-tone="ok"] {
    color: var(--success);
    border-color: color-mix(in oklab, var(--success) 40%, transparent);
    background: color-mix(in oklab, var(--success) 8%, var(--surface));
  }
  .ob-page__pill[data-tone="err"] {
    color: var(--error);
    border-color: color-mix(in oklab, var(--error) 40%, transparent);
    background: color-mix(in oklab, var(--error) 8%, var(--surface));
  }
  .ob-page__pill[data-tone="warn"] {
    color: var(--warning);
    border-color: color-mix(in oklab, var(--warning) 40%, transparent);
  }
  .ob-page__pill[data-tone="muted"] {
    color: var(--text-muted);
  }
  .ob-page__row-when {
    margin-left: auto;
    color: var(--text-muted);
    font-size: 0.6875rem;
    font-variant-numeric: tabular-nums;
  }
  .ob-page__row-body {
    margin: 0;
    font-size: 0.8125rem;
    color: var(--text-primary);
  }
  .ob-page__row-body code,
  .ob-page__row-link {
    font-family: var(--font-mono, ui-monospace, monospace);
    font-size: 0.75rem;
  }
  .ob-page__row-link {
    color: var(--brand, var(--text-primary));
    text-decoration: none;
  }
  .ob-page__row-link:hover {
    text-decoration: underline;
  }
  .ob-page__row-muted {
    color: var(--text-muted);
    font-style: italic;
  }
  .ob-page__stats {
    margin: 0;
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(140px, 1fr));
    gap: 0.25rem;
  }
  .ob-page__stats > div {
    padding: 0.25rem 0.5rem;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 6px;
    display: grid;
    gap: 1px;
  }
  .ob-page__stats dt {
    margin: 0;
    font-size: 0.625rem;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    color: var(--text-muted);
  }
  .ob-page__stats dd {
    margin: 0;
    font-size: 0.75rem;
    color: var(--text-primary);
    font-variant-numeric: tabular-nums;
  }
  .ob-page__last-error {
    background: var(--surface);
    border: 1px solid color-mix(in oklab, var(--error) 20%, var(--border));
    border-radius: 6px;
    padding: 0.375rem 0.5rem;
  }
  .ob-page__last-error summary {
    cursor: pointer;
    font-size: 0.75rem;
    color: var(--error);
    font-weight: 600;
  }
  .ob-page__last-error pre {
    margin: 0.375rem 0 0;
    font-family: var(--font-mono, ui-monospace, monospace);
    font-size: 0.7rem;
    white-space: pre-wrap;
    word-break: break-word;
    color: var(--text-primary);
    max-height: 8rem;
    overflow: auto;
  }
  .ob-page__row-actions {
    display: flex;
    justify-content: flex-end;
    gap: 0.375rem;
    flex-wrap: wrap;
  }
  .ob-page__action {
    background: var(--surface);
    border: 1px solid var(--border);
    color: var(--text-secondary);
    padding: 3px 10px;
    border-radius: 6px;
    font-size: 0.75rem;
    cursor: pointer;
  }
  .ob-page__action:hover:not(:disabled) {
    color: var(--text-primary);
    border-color: var(--border-strong);
  }
  .ob-page__action--danger:hover:not(:disabled) {
    color: var(--error);
    border-color: color-mix(in oklab, var(--error) 40%, transparent);
  }
  .ob-page__action:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }
  .ob-page__meta {
    margin: 0;
    color: var(--text-muted);
    font-size: 0.75rem;
    text-align: right;
  }
</style>
