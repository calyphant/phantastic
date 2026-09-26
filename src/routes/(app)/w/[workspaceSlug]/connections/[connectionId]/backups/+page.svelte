<!-- src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/backups/+page.svelte -->
<script lang="ts">
  import { page } from "$app/stores";
  import { goto } from "$app/navigation";
  import { onMount, onDestroy } from "svelte";
  import { createCalyphantApi } from "$lib/api";
  import { readAccessToken } from "$lib/utils/auth-cookies";
  import { toast } from "$lib/stores/toast.svelte";
  import { workspaceScopedStatusMessage } from "$lib/utils/workspace-api-errors";
  import { createBackupsStore } from "$lib/stores/backups.svelte";
  import { toBackupViewModel } from "$lib/viewmodels/backups";
  import { isBackupsAdmissionPayload } from "$lib/api/engine/backups";
  import type {
    BackupsAdmissionPayload,
    BackupsStorageSummaryResponse,
    ConnectionResponse,
  } from "$lib/api";
  import DeleteBackupModal from "$lib/components/backups/DeleteBackupModal.svelte";
  import ImportBackupModal from "$lib/components/backups/ImportBackupModal.svelte";

  const api = createCalyphantApi({
    getAccessToken: () => readAccessToken(),
  });
  const backupsApi = api.engine.backups;
  const conn = $derived($page.data?.connection as ConnectionResponse | undefined);
  const connId = $derived($page.data?.connectionId as string);
  const slug = $derived($page.data?.workspaceSlug as string);

  // ── Shared backup store (list polling, teardown on unmount) ──
  let store = $state<ReturnType<typeof createBackupsStore> | null>(null);
  const snap = $derived(
    store?.snapshot ?? {
      backups: [],
      total: 0,
      loading: true,
      error: null,
      hasActiveJob: false,
    }
  );
  const loadError = $derived.by(() => {
    const err = snap.error;
    if (!err) return "";
    if (err.kind === "network") return "Network error.";
    const scoped = workspaceScopedStatusMessage(err.failure.error.status);
    return scoped?.message ?? err.failure.error.error ?? "Couldn't load backups.";
  });

  // ── Storage summary (two pools, managed vs own) ──
  let storage = $state<BackupsStorageSummaryResponse | null>(null);
  let storageLoading = $state(true);
  let storageError = $state("");

  // ── UI state ──
  let triggering = $state(false);
  let showNewDialog = $state(false);
  let showImport = $state(false);
  let deleting = $state<{ id: string; label: string } | null>(null);
  let admission = $state<BackupsAdmissionPayload | null>(null);

  // ── New backup form ──
  let newLabel = $state("");
  let newFormat = $state<"calyph" | "sql">("calyph");
  let newSchemaOnly = $state(false);

  // ── Derived ──
  const hasActiveJob = $derived(snap.hasActiveJob);
  const completedCount = $derived(snap.backups.filter((b) => b.status === "completed").length);

  function scopedToast(
    status: number | undefined,
    fallbackTitle: string,
    fallbackMessage?: string
  ) {
    const scoped = workspaceScopedStatusMessage(status);
    if (scoped) toast.error(scoped.title, scoped.message);
    else toast.error(fallbackTitle, fallbackMessage);
  }

  // ── Load list + storage summary through the shared store ──
  async function loadStorage() {
    storageLoading = true;
    storageError = "";
    try {
      const res = await backupsApi.getStorageSummary();
      if (res.ok) {
        storage = res.data;
      } else {
        const scoped = workspaceScopedStatusMessage(res.meta.status);
        storageError = scoped?.message ?? res.error.error ?? "Couldn't load storage usage.";
      }
    } catch {
      storageError = "Network error.";
    } finally {
      storageLoading = false;
    }
  }

  // ── Trigger backup ──
  async function triggerBackup() {
    if (triggering || hasActiveJob) return;

    // Default label if empty
    const label =
      newLabel.trim() ||
      `Backup ${new Date().toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      })}`;

    triggering = true;
    admission = null;
    try {
      const res = await backupsApi.createBackup(connId, {
        label,
        format: newFormat,
        schema_only: newSchemaOnly,
      });

      if (res.ok) {
        toast.success("Backup started", `"${label}" is being created.`);
        showNewDialog = false;
        newLabel = "";
        newFormat = "calyph";
        newSchemaOnly = false;
        await store?.load();
        store?.startListPolling();
      } else {
        const kind = backupsApi.classifyFailure(res);
        if (kind === "storage_limit") {
          toast.error("Storage limit reached", "Delete old backups or upgrade your plan.");
        } else if (kind === "concurrent_backup") {
          toast.error("Already running", "Wait for the current backup to finish.");
        } else if (kind === "rate_limited") {
          toast.error("Please wait", "Too many backup jobs at once — try again shortly.");
        } else if (kind === "tier_forbidden") {
          toast.error("Backups require Builder+", "Upgrade to unlock this feature.");
        } else if (kind === "admission_refused" && isBackupsAdmissionPayload(res.error.detail)) {
          // Keep the dialog open on the admission panel — the user decides.
          admission = res.error.detail;
        } else {
          scopedToast(res.meta.status, "Backup failed", res.error.error ?? "Something went wrong.");
        }
      }
    } catch {
      toast.error("Network error");
    } finally {
      triggering = false;
    }
  }

  // ── Helpers ──
  function fmtBytes(bytes: number | null): string {
    if (!bytes) return "—";
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1_048_576) return `${(bytes / 1024).toFixed(1)} KB`;
    if (bytes < 1_073_741_824) return `${(bytes / 1_048_576).toFixed(1)} MB`;
    return `${(bytes / 1_073_741_824).toFixed(2)} GB`;
  }

  function fmtDate(iso: string | null): string {
    if (!iso) return "—";
    return new Date(iso).toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  }

  function fmtRelative(iso: string | null): string {
    if (!iso) return "—";
    const diff = Date.now() - new Date(iso).getTime();
    const minutes = Math.floor(diff / 60_000);
    const hours = Math.floor(diff / 3_600_000);
    const days = Math.floor(diff / 86_400_000);
    if (minutes < 1) return "just now";
    if (minutes < 60) return `${minutes}m ago`;
    if (hours < 24) return `${hours}h ago`;
    return `${days}d ago`;
  }

  const STATUS_COLORS: Record<string, { color: string; dot: string }> = {
    pending: { color: "var(--text-muted)", dot: "var(--text-muted)" },
    running: { color: "var(--brand)", dot: "var(--brand)" },
    completed: { color: "var(--success)", dot: "var(--success)" },
    failed: { color: "var(--error)", dot: "var(--error)" },
    restored: { color: "var(--info)", dot: "var(--info)" },
    unknown: { color: "var(--text-muted)", dot: "var(--text-muted)" },
  };

  function statusColors(kind: string) {
    return STATUS_COLORS[kind] ?? STATUS_COLORS.unknown;
  }

  const backupFormatOptions: Array<
    readonly [value: "calyph" | "sql", label: string, description: string]
  > = [
    [
      "calyph",
      "Calyphant format (.calyph)",
      "Compressed, fast restore. Recommended for most cases.",
    ],
    ["sql", "Plain SQL (.sql)", "Human-readable. Good for portability or inspecting the dump."],
  ];

  // Tier check — backups are Builder+
  const isBuilderPlus = $derived(
    ["builder", "team", "mega_team", "enterprise"].includes(
      $page.data?.workspace?.billing_tier ?? ""
    )
  );

  onMount(() => {
    store = createBackupsStore({
      api: backupsApi,
      getAccessToken: () => readAccessToken(),
      connectionId: connId,
    });
    void store.load();
    store.startListPolling();
    void loadStorage();
  });
  onDestroy(() => {
    store?.dispose();
    store = null;
  });
</script>

<svelte:head>
  <title>Backups — {conn?.name ?? "Connection"}</title>
</svelte:head>

<!-- ── Trigger backup dialog ── -->
{#if showNewDialog}
  <div class="overlay" role="dialog" aria-modal="true" aria-label="Create backup">
    <div class="dialog">
      <div class="dialog__head">
        <div class="dialog__head-left">
          <div class="dialog__icon">
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
              <path
                d="M8 2v8M4.5 6.5 8 10l3.5-3.5M2 13h12"
                stroke="var(--brand)"
                stroke-width="1.4"
                stroke-linecap="round"
                stroke-linejoin="round"
              />
            </svg>
          </div>
          <h3 class="dialog__title">Create backup</h3>
        </div>
        <button class="dialog__close" aria-label="Close" onclick={() => (showNewDialog = false)}>
          <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
            <path
              d="M2 2l10 10M12 2L2 12"
              stroke="currentColor"
              stroke-width="1.4"
              stroke-linecap="round"
            />
          </svg>
        </button>
      </div>

      <div class="dialog__body">
        <div class="field">
          <label class="field__label" for="bk-label"
            >Label <span class="field__opt">(optional)</span></label
          >
          <input
            id="bk-label"
            type="text"
            class="field__input"
            bind:value={newLabel}
            placeholder="e.g. Before v2 migration"
            maxlength="80"
          />
        </div>

        <div class="field">
          <span class="field__label" id="bk-format-label">Format</span>
          <div class="format-options" role="radiogroup" aria-labelledby="bk-format-label">
            {#each backupFormatOptions as [val, label, desc] (val)}
              <label class="format-option {newFormat === val ? 'format-option--active' : ''}">
                <input type="radio" bind:group={newFormat} value={val} class="sr-only" />
                <div class="format-option__dot"></div>
                <div class="format-option__text">
                  <span class="format-option__label">{label}</span>
                  <span class="format-option__desc">{desc}</span>
                </div>
              </label>
            {/each}
          </div>
        </div>

        <label class="check-row">
          <input type="checkbox" bind:checked={newSchemaOnly} />
          <div class="check-row__text">
            <span class="check-row__label">Schema only</span>
            <span class="check-row__desc"
              >Skip the actual data — just back up the structure (tables, indexes, constraints).
              Much smaller file.</span
            >
          </div>
        </label>

        <div class="dialog__note">
          <svg width="13" height="13" viewBox="0 0 13 13" fill="none">
            <circle cx="6.5" cy="6.5" r="5.5" stroke="var(--info)" stroke-width="1.1" />
            <path
              d="M6.5 4.5v3M6.5 9v.4"
              stroke="var(--info)"
              stroke-width="1.2"
              stroke-linecap="round"
            />
          </svg>
          <p>Backups run in the background. You can leave this page — the job keeps going.</p>
        </div>

        {#if admission}
          <div class="admission" role="alert">
            <p class="admission__message">{admission.message}</p>
            {#if admission.max_object_size_bytes !== undefined}
              <div class="admission__gate">
                <p class="admission__gate-title">Too big for a single file</p>
                <p class="admission__gate-desc">
                  Estimated {fmtBytes(admission.estimated_size_bytes ?? 0)} exceeds this storage target's
                  per-object ceiling of
                  {fmtBytes(admission.max_object_size_bytes)}. The Calyphant format splits data
                  across many parts, so the ceiling doesn't apply.
                </p>
                <button
                  class="btn-outline"
                  onclick={() => {
                    newFormat = "calyph";
                    admission = null;
                  }}
                >
                  Switch to Calyphant format and retry
                </button>
              </div>
            {/if}
            {#if (admission.suggested_deletions?.length ?? 0) > 0}
              <div class="admission__gate">
                <p class="admission__gate-title">Over your own storage cap</p>
                <p class="admission__gate-desc">
                  Free space by deleting, or
                  <a href="/w/{slug}/connections/{connId}/backups/storage">raise the limit</a>.
                  {#if admission.recovery_window_after}
                    Accepting the suggestions below would keep backups from
                    {fmtDate(admission.recovery_window_after.oldest)} to
                    {fmtDate(admission.recovery_window_after.newest)}.
                  {/if}
                  Nothing is auto-deleted — delete from the list yourself, then retry.
                </p>
                <ul class="admission__list">
                  {#each admission.suggested_deletions ?? [] as suggestion (suggestion.backup_id)}
                    <li>
                      <span class="mono">{suggestion.label}</span>
                      <span
                        >{fmtBytes(suggestion.size_bytes)} · {fmtDate(suggestion.created_at)}</span
                      >
                    </li>
                  {/each}
                </ul>
              </div>
            {/if}
          </div>
        {/if}
      </div>

      <div class="dialog__footer">
        <button class="btn-ghost" onclick={() => (showNewDialog = false)}>Cancel</button>
        <button class="btn-primary" onclick={triggerBackup} disabled={triggering || hasActiveJob}>
          {#if triggering}
            <span class="spinner-xs spinner-xs--white"></span>
            Starting…
          {:else}
            <svg width="13" height="13" viewBox="0 0 13 13" fill="none">
              <path
                d="M6.5 1v7.5M3.5 5.5 6.5 8.5 9.5 5.5M1 11.5h11"
                stroke="currentColor"
                stroke-width="1.3"
                stroke-linecap="round"
                stroke-linejoin="round"
              />
            </svg>
            Start backup
          {/if}
        </button>
      </div>
    </div>
  </div>
{/if}

<div class="bk-page">
  <!-- ── Header ── -->
  <div class="bk-header">
    <div class="bk-header__left">
      <div class="bk-icon">
        <svg width="20" height="20" viewBox="0 0 20 20" fill="none">
          <path
            d="M10 2.5v10M5.5 8.5 10 13l4.5-4.5M2.5 17h15"
            stroke="var(--brand)"
            stroke-width="1.5"
            stroke-linecap="round"
            stroke-linejoin="round"
          />
        </svg>
      </div>
      <div>
        <h1 class="bk-header__title">Backups</h1>
        <p class="bk-header__sub">
          Snapshot your database. Restore it fast if anything goes sideways.
        </p>
      </div>
    </div>

    <div class="bk-header__actions">
      <a href="/w/{slug}/connections/{connId}/backups/schedule" class="btn-outline">
        <svg width="13" height="13" viewBox="0 0 13 13" fill="none">
          <circle cx="6.5" cy="6.5" r="5.5" stroke="currentColor" stroke-width="1.1" />
          <path
            d="M6.5 4v2.5L8 8"
            stroke="currentColor"
            stroke-width="1.2"
            stroke-linecap="round"
          />
        </svg>
        Schedule
      </a>
      {#if !isBuilderPlus}
        <div class="upgrade-inline">
          <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
            <rect x="1" y="5" width="10" height="6" rx="1" stroke="currentColor" stroke-width="1" />
            <path
              d="M3 5V3.5a3 3 0 0 1 6 0V5"
              stroke="currentColor"
              stroke-width="1"
              stroke-linecap="round"
            />
          </svg>
          <a href="/w/{slug}/settings/billing" class="upgrade-inline__link">Builder+ required</a>
        </div>
      {:else}
        <button
          class="btn-outline"
          onclick={() => (showImport = true)}
          title="Import a .calyph file you downloaded earlier"
        >
          <svg width="13" height="13" viewBox="0 0 13 13" fill="none">
            <path
              d="M6.5 11.5V4M3.5 7 6.5 4 9.5 7M1 11.5h11"
              stroke="currentColor"
              stroke-width="1.3"
              stroke-linecap="round"
              stroke-linejoin="round"
            />
          </svg>
          Import
        </button>
        <button
          class="btn-primary"
          onclick={() => (showNewDialog = true)}
          disabled={hasActiveJob}
          title={hasActiveJob ? "Wait for the running backup to finish" : "Create a new backup"}
        >
          {#if hasActiveJob}
            <span class="pulse-icon">
              <svg width="13" height="13" viewBox="0 0 13 13" fill="none">
                <circle cx="6.5" cy="6.5" r="5" stroke="currentColor" stroke-width="1.2" />
                <path
                  d="M6.5 3v3.5l2 1.5"
                  stroke="currentColor"
                  stroke-width="1.2"
                  stroke-linecap="round"
                />
              </svg>
            </span>
            Running…
          {:else}
            <svg width="13" height="13" viewBox="0 0 13 13" fill="none">
              <path
                d="M6.5 1.5v8M3 5.5l3.5 4 3.5-4M1 11h11"
                stroke="currentColor"
                stroke-width="1.3"
                stroke-linecap="round"
                stroke-linejoin="round"
              />
            </svg>
            Trigger backup
          {/if}
        </button>
      {/if}
    </div>
  </div>

  {#if snap.loading}
    <div class="loading-state">
      <div class="loading-wrap">
        <svg width="28" height="28" viewBox="0 0 28 28" fill="none" class="spin">
          <circle cx="14" cy="14" r="11" stroke="var(--border)" stroke-width="2" />
          <path
            d="M14 3a11 11 0 0 1 11 11"
            stroke="var(--brand)"
            stroke-width="2"
            stroke-linecap="round"
          />
        </svg>
        <p>Loading backups…</p>
      </div>
    </div>
  {:else if loadError}
    <div class="error-state">
      <svg width="20" height="20" viewBox="0 0 20 20" fill="none">
        <circle cx="10" cy="10" r="8.5" stroke="var(--error)" stroke-width="1.3" />
        <path
          d="M10 6v4.5M10 13v.5"
          stroke="var(--error)"
          stroke-width="1.5"
          stroke-linecap="round"
        />
      </svg>
      <p>{loadError}</p>
      <button class="retry-btn" onclick={() => store?.load()}>Retry</button>
    </div>
  {:else}
    <!-- ── Storage summary strip (managed vs own pools) ── -->
    {#if storageLoading}
      <div class="storage-strip storage-strip--loading">
        <span>Loading storage usage…</span>
      </div>
    {:else if storageError}
      <div class="storage-strip storage-strip--error">
        <span>{storageError}</span>
        <button class="retry-btn" onclick={loadStorage}>Retry</button>
      </div>
    {:else if storage}
      {#if storage.over_limit}
        <div class="over-limit-banner" role="alert">
          <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
            <circle cx="7" cy="7" r="5.5" stroke="var(--warning)" stroke-width="1.1" />
            <path
              d="M7 4.5v2.5M7 9v.3"
              stroke="var(--warning)"
              stroke-width="1.2"
              stroke-linecap="round"
            />
          </svg>
          <p>
            Over your own storage cap — new backups to your bucket are refused until you free space
            or
            <a href="/w/{slug}/connections/{connId}/backups/storage">raise the limit</a>. Nothing
            was deleted.
          </p>
        </div>
      {/if}
      <div class="storage-strip">
        <div class="storage-pool">
          <span class="storage-strip__label">Calyphant-managed · counts toward plan</span>
          <span class="storage-strip__value">
            <strong>{fmtBytes(storage.calyphant.total_bytes)}</strong>
            <span class="storage-strip__of">{storage.calyphant.backup_count} backups</span>
          </span>
        </div>
        <div class="storage-pool">
          <span class="storage-strip__label">Your own storage · your cost</span>
          <span class="storage-strip__value">
            <strong>{fmtBytes(storage.external.total_bytes)}</strong>
            <span class="storage-strip__of">{storage.external.backup_count} backups</span>
          </span>
        </div>
        <div class="storage-strip__meta">
          <span>{snap.total} backup{snap.total !== 1 ? "s" : ""}</span>
          <span>·</span>
          <span>{completedCount} completed</span>
        </div>
      </div>
    {/if}

    <!-- ── Active job banner ── -->
    {#if hasActiveJob}
      {@const activeJob = snap.backups.find(
        (b) => b.status === "pending" || b.status === "running"
      )}
      {#if activeJob}
        <div class="active-banner">
          <div class="active-banner__left">
            <span class="active-banner__spinner">
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none" class="spin">
                <circle cx="8" cy="8" r="6" stroke="var(--border)" stroke-width="1.5" />
                <path
                  d="M8 2a6 6 0 0 1 6 6"
                  stroke="var(--brand)"
                  stroke-width="1.5"
                  stroke-linecap="round"
                />
              </svg>
            </span>
            <div>
              <p class="active-banner__label">
                {activeJob.status === "pending" ? "Backup queued" : "Backup in progress"}
              </p>
              <p class="active-banner__name">"{activeJob.label}"</p>
            </div>
          </div>
          <span class="active-banner__note">Refreshing every 5 seconds…</span>
        </div>
      {/if}
    {/if}

    <!-- ── Backups list ── -->
    {#if snap.backups.length === 0}
      <div class="empty-state">
        <div class="empty-state__icon">
          <svg width="40" height="40" viewBox="0 0 40 40" fill="none">
            <rect
              x="5"
              y="5"
              width="30"
              height="30"
              rx="6"
              stroke="var(--border-strong)"
              stroke-width="1.5"
            />
            <path
              d="M20 12v12M14 19l6 5 6-5M12 28h16"
              stroke="var(--border-strong)"
              stroke-width="1.5"
              stroke-linecap="round"
              stroke-linejoin="round"
            />
          </svg>
        </div>
        <h3 class="empty-state__title">No backups yet</h3>
        <p class="empty-state__sub">
          Hit "Trigger backup" to take your first snapshot. It runs in the background — you don't
          need to stay on this page.
        </p>
        {#if isBuilderPlus}
          <button class="btn-primary" onclick={() => (showNewDialog = true)}>
            Create first backup
          </button>
        {:else}
          <a href="/w/{slug}/settings/billing" class="btn-outline">Upgrade to Builder+</a>
        {/if}
      </div>
    {:else}
      <div class="bk-list">
        <!-- Column headers -->
        <div class="bk-list__header">
          <span class="col-label col-label--main">Label</span>
          <span class="col-label">Format</span>
          <span class="col-label">Size</span>
          <span class="col-label">Parts</span>
          <span class="col-label">Status</span>
          <span class="col-label col-label--date">Created</span>
          <span class="col-label">Actions</span>
        </div>

        {#each snap.backups as bk (bk.id)}
          {@const vm = toBackupViewModel(bk)}
          {@const sm = statusColors(vm.status.kind)}
          <div
            class="bk-row {bk.status === 'running' || bk.status === 'pending'
              ? 'bk-row--active'
              : ''}"
          >
            <!-- Label + schema tag + backup-row badges (privilege / unreachable) -->
            <div class="bk-row__main">
              <p class="bk-row__label" title={bk.label}>{bk.label}</p>
              {#if vm.schemaVersionShort}
                <span class="bk-row__version">v{vm.schemaVersionShort}</span>
              {/if}
              {#if vm.privilegeWarnings.length > 0}
                <span
                  class="row-badge row-badge--warn"
                  title={vm.privilegeWarnings.join("\n")}
                  aria-label="Privilege warning"
                >
                  <svg width="10" height="10" viewBox="0 0 10 10" fill="none" aria-hidden="true">
                    <path
                      d="M5 1L9 9H1L5 1z"
                      stroke="currentColor"
                      stroke-width="1.1"
                      stroke-linejoin="round"
                    />
                    <path
                      d="M5 4v2M5 7v.3"
                      stroke="currentColor"
                      stroke-width="1.2"
                      stroke-linecap="round"
                    />
                  </svg>
                  {vm.privilegeWarnings.length === 1
                    ? "Privilege"
                    : `${vm.privilegeWarnings.length} privilege`}
                </span>
              {/if}
              {#if vm.unreachableSince}
                <span
                  class="row-badge row-badge--error"
                  title="Backup object missing since {vm.unreachableSince}"
                  aria-label="Backup unreachable"
                >
                  <svg width="10" height="10" viewBox="0 0 10 10" fill="none" aria-hidden="true">
                    <circle cx="5" cy="5" r="4" stroke="currentColor" stroke-width="1" />
                    <path
                      d="M5 3v2.5M5 7v.3"
                      stroke="currentColor"
                      stroke-width="1.1"
                      stroke-linecap="round"
                    />
                  </svg>
                  Unreachable
                </span>
              {/if}
            </div>

            <!-- Format -->
            <span class="bk-row__format">{vm.formatLabel}</span>

            <!-- Size -->
            <span class="bk-row__size">{fmtBytes(bk.size_bytes)}</span>

            <!-- Parts -->
            <span class="bk-row__parts">
              {bk.part_count > 1 ? `${bk.part_count} parts` : "1 part"}
            </span>

            <!-- Status -->
            <div class="bk-row__status">
              <span
                class="status-dot"
                style="background: {sm.dot}"
                class:status-dot--pulse={bk.status === "running"}
              ></span>
              <span class="status-label" style="color: {sm.color}">{vm.status.label}</span>
            </div>

            <!-- Date -->
            <span class="bk-row__date" title={fmtDate(bk.created_at)}>
              {fmtRelative(bk.created_at)}
            </span>

            <!-- Actions -->
            <div class="bk-row__actions">
              {#if vm.capabilities.canDiff}
                <button
                  type="button"
                  class="action-btn"
                  title="View details & restore"
                  onclick={() => goto(`/w/${slug}/connections/${connId}/backups/${bk.id}`)}
                >
                  <svg width="13" height="13" viewBox="0 0 13 13" fill="none">
                    <path
                      d="M1 6.5h11M6.5 1l5.5 5.5L6.5 12"
                      stroke="currentColor"
                      stroke-width="1.3"
                      stroke-linecap="round"
                      stroke-linejoin="round"
                    />
                  </svg>
                  Details
                </button>
              {:else if bk.status === "failed"}
                <span class="action-failed" title={bk.error ?? "Unknown error"}>
                  <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
                    <circle cx="6" cy="6" r="5" stroke="var(--error)" stroke-width="1" />
                    <path
                      d="M6 4v2.5M6 8v.4"
                      stroke="var(--error)"
                      stroke-width="1.1"
                      stroke-linecap="round"
                    />
                  </svg>
                  Failed
                </span>
              {:else}
                <span class="action-pending">
                  {bk.status === "pending" ? "Queued" : "Running"}
                </span>
              {/if}
              {#if vm.capabilities.canDelete}
                <button
                  type="button"
                  class="action-btn action-btn--danger"
                  title="Delete backup"
                  aria-label="Delete backup {bk.label}"
                  onclick={() => (deleting = { id: bk.id, label: bk.label })}
                >
                  <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
                    <path
                      d="M4 1.5h4M1.5 3.5h9M3.5 3.5v6a1 1 0 0 0 1 1h3a1 1 0 0 0 1-1v-6"
                      stroke="currentColor"
                      stroke-width="1.1"
                      stroke-linecap="round"
                      stroke-linejoin="round"
                    />
                  </svg>
                </button>
              {/if}
            </div>
          </div>
        {/each}
      </div>
    {/if}
  {/if}

  <!-- ── Info strip at bottom ── -->
  <div class="info-strip">
    <div class="info-strip__item">
      <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
        <circle cx="7" cy="7" r="5.5" stroke="var(--info)" stroke-width="1.1" />
        <path
          d="M7 4.5v3M7 9.5v.3"
          stroke="var(--info)"
          stroke-width="1.2"
          stroke-linecap="round"
        />
      </svg>
      <p>Your data stays safe on R2 storage — we never touch your actual database files.</p>
    </div>
    <div class="info-strip__item">
      <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
        <circle cx="7" cy="7" r="5.5" stroke="var(--info)" stroke-width="1.1" />
        <path
          d="M7 4.5v3M7 9.5v.3"
          stroke="var(--info)"
          stroke-width="1.2"
          stroke-linecap="round"
        />
      </svg>
      <p>
        Restores are two-phase: first you see what would change, then you confirm. Nothing gets
        applied by accident.
      </p>
    </div>
  </div>
</div>

{#if showImport}
  <ImportBackupModal
    api={backupsApi}
    connectionId={connId}
    onClose={() => (showImport = false)}
    onImported={() => {
      showImport = false;
      void store?.load();
    }}
  />
{/if}

{#if deleting}
  <DeleteBackupModal
    api={backupsApi}
    connectionId={connId}
    backupId={deleting.id}
    backupLabel={deleting.label}
    onClose={() => (deleting = null)}
    onDeleted={() => {
      deleting = null;
      void store?.load();
    }}
  />
{/if}

<style>
  .bk-page {
    max-width: 1100px;
    margin: 0 auto;
    padding: 1.75rem 1.5rem;
    display: flex;
    flex-direction: column;
    gap: 1.25rem;
  }

  /* ── Header ── */
  .bk-header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 1rem;
    flex-wrap: wrap;
  }

  .bk-header__left {
    display: flex;
    align-items: center;
    gap: 0.875rem;
  }

  .bk-icon {
    width: 44px;
    height: 44px;
    border-radius: 11px;
    background: var(--brand-subtle);
    border: 1px solid var(--brand-border);
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }

  .bk-header__title {
    font-size: 1.5rem;
    font-weight: 700;
    color: var(--text-primary);
    margin: 0 0 3px;
    letter-spacing: -0.02em;
    font-family: var(--font-mono);
  }

  .bk-header__sub {
    font-size: 0.875rem;
    color: var(--text-muted);
    margin: 0;
  }

  .bk-header__actions {
    display: flex;
    align-items: center;
    gap: 0.625rem;
    flex-wrap: wrap;
  }

  /* Buttons */
  .btn-primary {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 0.5rem 1.125rem;
    background: var(--brand);
    color: #fff;
    border: none;
    border-radius: var(--radius-md);
    font-size: 0.8125rem;
    font-weight: 600;
    cursor: pointer;
    font-family: var(--font-sans);
    transition: background 0.15s;
    white-space: nowrap;
  }
  .btn-primary:hover:not(:disabled) {
    background: var(--brand-hover);
  }
  .btn-primary:disabled {
    opacity: 0.55;
    cursor: not-allowed;
  }

  .btn-outline {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 0.4375rem 0.875rem;
    background: var(--surface);
    color: var(--text-secondary);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    font-size: 0.8125rem;
    font-weight: 500;
    cursor: pointer;
    font-family: var(--font-sans);
    text-decoration: none;
    transition:
      border-color 0.15s,
      color 0.15s;
    white-space: nowrap;
  }
  .btn-outline:hover {
    border-color: var(--border-strong);
    color: var(--text-primary);
  }

  .btn-ghost {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 0.4375rem 0.875rem;
    background: none;
    color: var(--text-secondary);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    font-size: 0.8125rem;
    font-weight: 500;
    cursor: pointer;
    font-family: var(--font-sans);
    transition: color 0.15s;
  }
  .btn-ghost:hover {
    color: var(--text-primary);
  }

  .upgrade-inline {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    font-size: 0.8125rem;
    color: var(--text-muted);
    background: var(--warning-subtle);
    border: 1px solid var(--warning-border);
    padding: 0.4375rem 0.75rem;
    border-radius: var(--radius-md);
  }

  .upgrade-inline__link {
    color: var(--warning);
    font-weight: 600;
    text-decoration: none;
    transition: opacity 0.15s;
  }
  .upgrade-inline__link:hover {
    opacity: 0.8;
  }

  .pulse-icon {
    display: inline-flex;
    animation: pulse-spin 1.5s linear infinite;
  }
  @keyframes pulse-spin {
    to {
      transform: rotate(360deg);
    }
  }

  /* ── Loading / Error ── */
  .loading-state,
  .error-state {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 0.875rem;
    padding: 5rem 2rem;
    text-align: center;
    font-size: 0.875rem;
    color: var(--text-muted);
  }

  .loading-wrap {
    display: flex;
    align-items: center;
    gap: 0.75rem;
  }

  .spin {
    animation: spin 1s linear infinite;
  }
  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }

  .retry-btn {
    padding: 0.4375rem 1rem;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    font-size: 0.8125rem;
    color: var(--text-secondary);
    cursor: pointer;
    font-family: var(--font-sans);
  }
  .retry-btn:hover {
    border-color: var(--border-strong);
  }

  /* ── Storage strip ── */
  .storage-strip {
    display: flex;
    align-items: center;
    gap: 1.5rem;
    padding: 0.875rem 1.25rem;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    flex-wrap: wrap;
  }

  .storage-strip__label {
    font-size: 0.6875rem;
    color: var(--text-muted);
    font-weight: 500;
    text-transform: uppercase;
    letter-spacing: 0.05em;
  }

  .storage-strip__value {
    font-size: 0.9375rem;
    font-family: var(--font-mono);
    font-weight: 600;
    color: var(--text-primary);
    display: flex;
    align-items: baseline;
    gap: 5px;
  }

  .storage-strip__of {
    font-size: 0.75rem;
    color: var(--text-muted);
    font-weight: 400;
    font-family: var(--font-sans);
  }

  .storage-pool {
    display: flex;
    flex-direction: column;
    gap: 1px;
    flex: 1;
    min-width: 180px;
  }

  .storage-strip--loading,
  .storage-strip--error {
    font-size: 0.8125rem;
    color: var(--text-muted);
    align-items: center;
  }

  .storage-strip--error {
    color: var(--error);
    justify-content: space-between;
  }

  .over-limit-banner {
    display: flex;
    align-items: flex-start;
    gap: 8px;
    padding: 0.875rem 1.25rem;
    background: color-mix(in oklab, var(--warning) 8%, var(--surface));
    border: 1px solid var(--warning-border);
    border-radius: var(--radius-lg);
    font-size: 0.8125rem;
    color: var(--text-secondary);
    line-height: 1.5;
  }

  .over-limit-banner svg {
    flex-shrink: 0;
    margin-top: 1px;
  }

  .over-limit-banner p {
    margin: 0;
  }

  .over-limit-banner a {
    color: var(--warning);
    font-weight: 600;
  }

  .storage-strip__meta {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    font-size: 0.75rem;
    color: var(--text-muted);
    flex-shrink: 0;
  }

  /* ── Active banner ── */
  .active-banner {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
    padding: 0.875rem 1.25rem;
    background: color-mix(in oklab, var(--brand) 6%, var(--surface));
    border: 1px solid var(--brand-border);
    border-radius: var(--radius-lg);
    flex-wrap: wrap;
    animation: fade-in 0.2s ease both;
  }

  @keyframes fade-in {
    from {
      opacity: 0;
      transform: translateY(-4px);
    }
    to {
      opacity: 1;
      transform: translateY(0);
    }
  }

  .active-banner__left {
    display: flex;
    align-items: center;
    gap: 0.75rem;
  }

  .active-banner__spinner {
    flex-shrink: 0;
  }

  .active-banner__label {
    font-size: 0.8125rem;
    font-weight: 600;
    color: var(--brand);
    margin: 0 0 2px;
  }

  .active-banner__name {
    font-size: 0.75rem;
    color: var(--text-secondary);
    margin: 0;
    font-family: var(--font-mono);
  }

  .active-banner__note {
    font-size: 0.75rem;
    color: var(--text-muted);
    font-style: italic;
  }

  /* ── Empty state ── */
  .empty-state {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.875rem;
    padding: 5rem 2rem;
    text-align: center;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-xl);
  }

  .empty-state__icon {
    opacity: 0.5;
  }

  .empty-state__title {
    font-size: 1.125rem;
    font-weight: 700;
    color: var(--text-primary);
    margin: 0;
    font-family: var(--font-mono);
  }

  .empty-state__sub {
    font-size: 0.875rem;
    color: var(--text-secondary);
    margin: 0;
    max-width: 38ch;
    line-height: 1.6;
  }

  /* ── Backup list ── */
  .bk-list {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-xl);
    overflow: hidden;
  }

  .bk-list__header {
    display: grid;
    grid-template-columns: 1fr 110px 90px 80px 100px 100px 90px;
    gap: 0.5rem;
    padding: 0.5625rem 1.25rem;
    background: var(--surface-subtle);
    border-bottom: 1px solid var(--border);
  }

  .col-label {
    font-size: 0.625rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.07em;
    color: var(--text-muted);
    white-space: nowrap;
  }

  .bk-row {
    display: grid;
    grid-template-columns: 1fr 110px 90px 80px 100px 100px 90px;
    gap: 0.5rem;
    align-items: center;
    padding: 0.75rem 1.25rem;
    border-bottom: 1px solid var(--border);
    transition: background 0.12s;
  }

  .bk-row:last-child {
    border-bottom: none;
  }

  .bk-row:hover {
    background: var(--surface-subtle);
  }

  .bk-row--active {
    background: color-mix(in oklab, var(--brand) 4%, var(--surface));
  }

  .bk-row--active:hover {
    background: color-mix(in oklab, var(--brand) 6%, var(--surface));
  }

  .bk-row__main {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }

  .bk-row__label {
    font-size: 0.8125rem;
    font-weight: 600;
    color: var(--text-primary);
    margin: 0;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .bk-row__version {
    font-family: var(--font-mono);
    font-size: 0.6rem;
    color: var(--text-muted);
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    padding: 1px 5px;
    border-radius: 3px;
    width: fit-content;
  }

  .row-badge {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    width: fit-content;
    font-size: 0.625rem;
    font-weight: 600;
    padding: 1px 6px;
    border-radius: 3px;
    line-height: 1.4;
  }
  .row-badge--warn {
    color: var(--warning);
    background: color-mix(in oklab, var(--warning) 12%, transparent);
    border: 1px solid color-mix(in oklab, var(--warning) 35%, transparent);
  }
  .row-badge--error {
    color: var(--error);
    background: color-mix(in oklab, var(--error) 12%, transparent);
    border: 1px solid color-mix(in oklab, var(--error) 35%, transparent);
  }
  .bk-row__main > .row-badge {
    margin-top: 2px;
  }

  .bk-row__format {
    font-family: var(--font-mono);
    font-size: 0.75rem;
    color: var(--text-muted);
  }

  .bk-row__size,
  .bk-row__parts,
  .bk-row__date {
    font-size: 0.8125rem;
    color: var(--text-secondary);
    font-family: var(--font-mono);
  }

  .bk-row__status {
    display: flex;
    align-items: center;
    gap: 6px;
  }

  .status-dot {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    flex-shrink: 0;
    transition: box-shadow 0.3s;
  }

  .status-dot--pulse {
    animation: status-pulse 1.8s ease-in-out infinite;
  }

  @keyframes status-pulse {
    0%,
    100% {
      box-shadow: 0 0 0 0 currentColor;
    }
    50% {
      box-shadow: 0 0 0 4px transparent;
    }
  }

  .status-label {
    font-size: 0.75rem;
    font-weight: 600;
  }

  .bk-row__actions {
    display: flex;
    align-items: center;
  }

  .action-btn {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 4px 10px;
    font-size: 0.75rem;
    font-weight: 500;
    color: var(--text-secondary);
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    text-decoration: none;
    transition:
      border-color 0.12s,
      color 0.12s;
    white-space: nowrap;
  }
  .action-btn:hover {
    border-color: var(--border-strong);
    color: var(--text-primary);
  }

  .action-btn--danger:hover {
    border-color: var(--error-border);
    color: var(--error);
  }

  .action-failed {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    font-size: 0.75rem;
    color: var(--error);
    cursor: help;
  }

  .action-pending {
    font-size: 0.75rem;
    color: var(--text-muted);
    font-style: italic;
  }

  /* ── Info strip ── */
  .info-strip {
    display: flex;
    gap: 1.25rem;
    flex-wrap: wrap;
  }

  .info-strip__item {
    display: flex;
    align-items: flex-start;
    gap: 7px;
    flex: 1;
    min-width: 220px;
    padding: 0.875rem 1rem;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    font-size: 0.8125rem;
    color: var(--text-secondary);
    line-height: 1.5;
  }

  .info-strip__item svg {
    flex-shrink: 0;
    margin-top: 1px;
  }
  .info-strip__item p {
    margin: 0;
  }

  /* ── Dialog ── */
  .overlay {
    position: fixed;
    inset: 0;
    background: rgba(0, 0, 0, 0.5);
    z-index: 500;
    display: flex;
    align-items: center;
    justify-content: center;
    backdrop-filter: blur(3px);
    animation: fade-in-bg 0.15s ease both;
  }

  @keyframes fade-in-bg {
    from {
      opacity: 0;
    }
    to {
      opacity: 1;
    }
  }

  .dialog {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-xl);
    box-shadow: var(--shadow-xl);
    width: min(480px, calc(100vw - 2rem));
    overflow: hidden;
    animation: dialog-in 0.2s cubic-bezier(0.16, 1, 0.3, 1) both;
  }

  @keyframes dialog-in {
    from {
      opacity: 0;
      transform: translateY(12px) scale(0.97);
    }
    to {
      opacity: 1;
      transform: translateY(0) scale(1);
    }
  }

  .dialog__head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 1rem 1.25rem;
    border-bottom: 1px solid var(--border);
    background: var(--surface-subtle);
  }

  .dialog__head-left {
    display: flex;
    align-items: center;
    gap: 0.625rem;
  }

  .dialog__icon {
    width: 30px;
    height: 30px;
    border-radius: 8px;
    background: var(--brand-subtle);
    border: 1px solid var(--brand-border);
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }

  .dialog__title {
    font-size: 0.9375rem;
    font-weight: 700;
    color: var(--text-primary);
    margin: 0;
  }

  .dialog__close {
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
  .dialog__close:hover {
    color: var(--text-primary);
  }

  .dialog__body {
    padding: 1.25rem;
    display: flex;
    flex-direction: column;
    gap: 1rem;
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

  .dialog__note {
    display: flex;
    align-items: flex-start;
    gap: 7px;
    padding: 0.625rem 0.875rem;
    background: var(--info-subtle);
    border: 1px solid var(--info-border);
    border-radius: var(--radius-md);
    font-size: 0.8125rem;
    color: var(--text-secondary);
    line-height: 1.5;
  }
  .dialog__note svg {
    flex-shrink: 0;
    margin-top: 1px;
  }
  .dialog__note p {
    margin: 0;
  }

  /* ── Admission payload panel (409 two-gate refusal) ── */
  .admission {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
    padding: 0.875rem 1rem;
    background: color-mix(in oklab, var(--warning) 7%, var(--surface));
    border: 1px solid var(--warning-border);
    border-radius: var(--radius-md);
  }

  .admission__message {
    font-size: 0.8125rem;
    font-weight: 600;
    color: var(--warning);
    margin: 0;
    line-height: 1.5;
  }

  .admission__gate {
    display: flex;
    flex-direction: column;
    gap: 0.375rem;
  }

  .admission__gate-title {
    font-size: 0.75rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: var(--text-secondary);
    margin: 0;
  }

  .admission__gate-desc {
    font-size: 0.8125rem;
    color: var(--text-secondary);
    margin: 0;
    line-height: 1.5;
  }

  .admission__gate-desc a {
    color: var(--brand);
    font-weight: 600;
  }

  .admission__list {
    list-style: none;
    padding: 0;
    margin: 0;
    display: flex;
    flex-direction: column;
    gap: 4px;
    max-height: 160px;
    overflow-y: auto;
  }

  .admission__list li {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 0.5rem;
    font-size: 0.75rem;
    color: var(--text-secondary);
    padding: 0.375rem 0.625rem;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
  }

  .admission__list .mono {
    font-family: var(--font-mono);
    font-weight: 600;
    color: var(--text-primary);
  }

  /* Form fields */
  .field {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .field__label {
    font-size: 0.8125rem;
    font-weight: 600;
    color: var(--text-secondary);
  }

  .field__opt {
    font-weight: 400;
    color: var(--text-muted);
    font-size: 0.75rem;
  }

  .field__input {
    padding: 0.5625rem 0.875rem;
    font-family: var(--font-sans);
    font-size: 0.875rem;
    color: var(--text-primary);
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    outline: none;
    transition: border-color 0.15s;
  }
  .field__input:focus {
    border-color: var(--brand);
    box-shadow: 0 0 0 3px var(--focus-ring);
  }

  /* Format options */
  .format-options {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .format-option {
    display: flex;
    align-items: flex-start;
    gap: 10px;
    padding: 0.75rem;
    background: var(--surface-subtle);
    border: 1.5px solid var(--border);
    border-radius: var(--radius-md);
    cursor: pointer;
    transition: border-color 0.15s;
  }

  .format-option--active {
    border-color: var(--brand);
    background: var(--brand-subtle);
  }

  .format-option__dot {
    width: 14px;
    height: 14px;
    border-radius: 50%;
    border: 1.5px solid var(--border-strong);
    flex-shrink: 0;
    margin-top: 2px;
    transition:
      border-color 0.15s,
      background 0.15s;
  }

  .format-option--active .format-option__dot {
    border-color: var(--brand);
    background: var(--brand);
    box-shadow: inset 0 0 0 3px var(--surface);
  }

  .format-option__text {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .format-option__label {
    font-size: 0.8125rem;
    font-weight: 600;
    color: var(--text-primary);
  }

  .format-option__desc {
    font-size: 0.75rem;
    color: var(--text-muted);
    line-height: 1.4;
  }

  /* Checkbox row */
  .check-row {
    display: flex;
    align-items: flex-start;
    gap: 10px;
    cursor: pointer;
  }

  .check-row input {
    margin-top: 2px;
    accent-color: var(--brand);
    flex-shrink: 0;
  }

  .check-row__text {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .check-row__label {
    font-size: 0.875rem;
    font-weight: 600;
    color: var(--text-primary);
  }

  .check-row__desc {
    font-size: 0.8125rem;
    color: var(--text-muted);
    line-height: 1.4;
  }

  /* Spinner */
  .spinner-xs {
    width: 12px;
    height: 12px;
    border: 1.5px solid rgba(255, 255, 255, 0.3);
    border-top-color: #fff;
    border-radius: 50%;
    animation: spin 0.6s linear infinite;
    flex-shrink: 0;
  }

  .sr-only {
    position: absolute;
    width: 1px;
    height: 1px;
    padding: 0;
    margin: -1px;
    overflow: hidden;
    clip: rect(0, 0, 0, 0);
    white-space: nowrap;
    border: 0;
  }

  /* ── Responsive ── */
  @media (max-width: 900px) {
    .bk-list__header {
      display: none;
    }
    .bk-row {
      grid-template-columns: 1fr;
      gap: 0.25rem;
      padding: 0.875rem 1rem;
    }
    .bk-row__format::before {
      content: "Format: ";
      color: var(--text-muted);
      font-family: var(--font-sans);
    }
    .bk-row__size::before {
      content: "Size: ";
      color: var(--text-muted);
      font-family: var(--font-sans);
    }
    .bk-row__date::before {
      content: "Created ";
      color: var(--text-muted);
      font-family: var(--font-sans);
    }
    .bk-row__parts {
      display: none;
    }
  }

  @media (max-width: 600px) {
    .bk-page {
      padding: 1rem;
    }
    .storage-strip {
      flex-direction: column;
      gap: 0.75rem;
    }
  }
</style>
