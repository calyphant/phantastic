<!-- src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/schema/history-diff/+page.svelte -->
<!--
  HISTORY DIFF
  Compare two points in your migration timeline and see exactly what SQL
  changed between them — added tables, dropped columns, renamed indexes, all of it.

  API used:
  - MigrationsApi.list(connectionId) → get the migration list with order_index values
  - SchemaApi.historyDiff(connectionId, { from_order_index, to_order_index, semantic? })
    → returns { from_version, to_version, migration_count, changes[], up_sql, down_sql,
                has_destructive_changes, summary }

  UI rules (from spec):
  - Load migration list on mount (blueprint-style, no polling)
  - Let user pick "from" and "to" order_index via selectors
  - Validate: from < to; both selected before allowing run
  - Show up_sql + down_sql in copyable code blocks
  - Flag destructive changes visually
  - Semantic diff toggle burns quota — label it clearly
-->
<script lang="ts">
  import { page } from "$app/stores";
  import { onMount } from "svelte";
  import { createCalyphantApi } from "$lib/api";
  import { readAccessToken } from "$lib/utils/auth-cookies";
  import { toast } from "$lib/stores/toast.svelte";
  import { workspaceScopedStatusMessage } from "$lib/utils/workspace-api-errors";
  import type { ApiFailure, MigrationResponse, SchemaHistoryDiffResponse, SchemaDiffChange, SchemaChangeKind } from "$lib/api";
  import MigrationSaveChangeModal from "$lib/components/migrations/MigrationSaveChangeModal.svelte";
  import { buildHistoryDiffSaveChangePayload } from "$lib/stores/migrations/history-diff-save-change-payload";
  import type {
    MigrationSaveChangePayload,
    SaveChangeFetchers,
  } from "$lib/stores/migrations/save-change-state.svelte";
  import type { MigrationRecoveryKey } from "$lib/stores/migrations/failure-recovery";

  const api = createCalyphantApi({
    getAccessToken: () => readAccessToken(),
  });

  const conn   = $derived($page.data?.connection);
  const slug   = $derived($page.data?.workspaceSlug as string);
  const connId = $derived($page.data?.connectionId as string);

  const backHref = $derived(`/w/${slug}/connections/${connId}/schema`);

  // ── Migration list ────────────────────────────────────────────────────────
  let migrations    = $state<MigrationResponse[]>([]);
  let loadingMigs   = $state(true);
  let loadError     = $state("");

  // ── Picker state ──────────────────────────────────────────────────────────
  let fromIndex  = $state<number | null>(null);
  let toIndex    = $state<number | null>(null);
  let useSemantic = $state(false);

  // ── Result state ─────────────────────────────────────────────────────────
  type DiffResult = SchemaHistoryDiffResponse;

  let result      = $state<DiffResult | null>(null);
  let running     = $state(false);
  let runError    = $state("");

  // ── Active SQL tab ────────────────────────────────────────────────────────
  let sqlTab = $state<"up" | "down">("up");

  // ── Copy state ────────────────────────────────────────────────────────────
  let copiedUp   = $state(false);
  let copiedDown = $state(false);

  // ── Derived ───────────────────────────────────────────────────────────────
  // Applied migrations sorted by order_index ascending — these are the valid range
  const appliedMigs = $derived(
    [...migrations]
      .filter((m) => m.applied)
      .sort((a, b) => a.order_index - b.order_index)
  );

  const canRun = $derived(
    fromIndex !== null &&
    toIndex !== null &&
    fromIndex < toIndex &&
    !running
  );

  const fromMig = $derived(
    fromIndex !== null
      ? appliedMigs.find((m) => m.order_index === fromIndex) ?? null
      : null
  );

  const toMig = $derived(
    toIndex !== null
      ? appliedMigs.find((m) => m.order_index === toIndex) ?? null
      : null
  );

  const migsBetween = $derived(
    fromIndex !== null && toIndex !== null
      ? appliedMigs.filter(
          (m) => m.order_index > fromIndex! && m.order_index <= toIndex!
        ).length
      : 0
  );

  // ── Load migrations ───────────────────────────────────────────────────────
  async function loadMigrations() {
    loadingMigs = true;
    loadError   = "";
    try {
      const res = await api.engine.migrations.list(connId, { applied: true, limit: 500 });
      if (res.ok) {
        migrations = Array.isArray(res.data) ? res.data : [];
      } else {
        loadError = res.error.error ?? "Couldn't load migration history.";
      }
    } catch {
      loadError = "Network error loading migrations.";
    } finally {
      loadingMigs = false;
    }
  }

  // ── Run diff ──────────────────────────────────────────────────────────────
  async function runDiff() {
    if (!canRun) return;
    runError = "";
    result   = null;
    running  = true;

    try {
      const res = await api.engine.schema.historyDiff(connId, {
        from_order_index: fromIndex!,
        to_order_index:   toIndex!,
        semantic:         useSemantic || undefined,
        scratch_url:      null,
      });

      if (res.ok) {
        result = res.data;
      } else {
        const scoped = workspaceScopedStatusMessage(res.meta.status);
        runError = scoped?.message ?? res.error.error ?? "Diff failed. Try again.";
        toast.error(scoped?.title ?? "Diff failed", runError);
      }
    } catch {
      runError = "Network error running diff.";
      toast.error("Network error", runError);
    } finally {
      running = false;
    }
  }

  // ── Copy SQL ──────────────────────────────────────────────────────────────
  async function copySql(which: "up" | "down") {
    const sql = which === "up" ? result?.up_sql : result?.down_sql;
    if (!sql) return;
    try {
      await navigator.clipboard.writeText(sql);
      if (which === "up") {
        copiedUp = true;
        setTimeout(() => (copiedUp = false), 2000);
      } else {
        copiedDown = true;
        setTimeout(() => (copiedDown = false), 2000);
      }
      toast.success("Copied to clipboard");
    } catch {
      toast.error("Couldn't copy to clipboard");
    }
  }

  // ── Reset ─────────────────────────────────────────────────────────────────
  function reset() {
    result    = null;
    runError  = "";
    copiedUp  = false;
    copiedDown = false;
  }

  // ── Save-as-migration (surface map § 4.5 "Schema history diff", task 28)
  // The diff response already carries backend-authored up/down SQL and a typed
  // change list — everything `MigrationSaveChangeModal` needs. `generated_by`
  // is fixed at "diff" in the builder.
  const migrationSaveChangeFetchers: SaveChangeFetchers = {
    validate: (connectionId, body, signal) =>
      api.engine.migrations.validate(connectionId, body, undefined, signal),
    create: (connectionId, body, signal) =>
      api.engine.migrations.create(connectionId, body, undefined, signal),
    classifyFailure: (failure: ApiFailure) =>
      api.engine.migrations.classifyFailure(failure) as MigrationRecoveryKey | "not_found",
  };

  let saveChangeRequest = $state<MigrationSaveChangePayload | null>(null);

  function openCreateMigrationFromDiff() {
    if (!result) return;
    saveChangeRequest = buildHistoryDiffSaveChangePayload(result, {
      workspaceSlug: slug,
      connectionId: connId,
    });
  }

  function closeSaveChangeRequest() {
    saveChangeRequest = null;
  }

  function handleSaveChangeSuccess() {
    // § 4.5 refresh target for this surface is `timeline`, which lives on a
    // sibling page and picks up `migration_created` via `event-refresh-
    // dispatcher`. Nothing local to invalidate — the diff result stays valid
    // as a historical view.
    closeSaveChangeRequest();
    toast.success("Migration saved");
  }

  // ── Change helpers ────────────────────────────────────────────────────────
  type Change = SchemaDiffChange;

  function changeKind(c: Change): SchemaChangeKind {
    return c.kind;
  }

  function changeObjectType(c: Change): string {
    return c.object_type;
  }

  function changeObjectName(c: Change): string {
    return c.object_name;
  }

  function changeTableName(c: Change): string | null {
    return c.table_name;
  }

  function changeIsDestructive(c: Change): boolean {
    return c.is_destructive === true;
  }

  function changeDetail(c: Change): string | null {
    return c.detail ?? null;
  }

  // SchemaChangeKind is always "<object>_<verb>" — classify by verb suffix.
  function changeVerb(k: SchemaChangeKind): "added" | "dropped" | "modified" {
    if (k.endsWith("_added")) return "added";
    if (k.endsWith("_dropped")) return "dropped";
    return "modified";
  }

  function kindColor(k: SchemaChangeKind): string {
    const verb = changeVerb(k);
    if (verb === "added") return "var(--success)";
    if (verb === "dropped") return "var(--error)";
    return "var(--warning)";
  }

  function kindLabel(k: SchemaChangeKind): string {
    const verb = changeVerb(k);
    if (verb === "added") return "Added";
    if (verb === "dropped") return "Dropped";
    if (k.endsWith("_type_changed")) return "Type changed";
    if (k.endsWith("_renamed")) return "Renamed";
    return "Modified";
  }

  function objectTypeLabel(t: string): string {
    const map: Record<string, string> = {
      table: "Tables", column: "Columns", index: "Indexes",
      constraint: "Constraints", foreign_key: "Foreign Keys",
      view: "Views", enum: "Enum Types", sequence: "Sequences",
      function: "Functions", extension: "Extensions",
    };
    return map[t] ?? t.replace(/_/g, " ");
  }

  // Group changes by object_type
  const groupedChanges = $derived<Record<string, Change[]>>(
    (() => {
      if (!result) return {};
      const groups: Record<string, Change[]> = {};
      for (const c of result.changes) {
        const key = changeObjectType(c);
        if (!groups[key]) groups[key] = [];
        groups[key].push(c);
      }
      return groups;
    })()
  );

  const destructiveCount = $derived(
    result?.changes.filter(changeIsDestructive).length ?? 0
  );

  const addedCount   = $derived(result?.changes.filter(c => changeVerb(changeKind(c)) === "added").length ?? 0);
  const droppedCount = $derived(result?.changes.filter(c => changeVerb(changeKind(c)) === "dropped").length ?? 0);
  const alteredCount = $derived(result?.changes.filter(c => changeVerb(changeKind(c)) === "modified").length ?? 0);

  // Format date for display
  function fmtDate(iso: string): string {
    try {
      return new Date(iso).toLocaleDateString("en-US", {
        month: "short", day: "numeric", year: "numeric",
        hour: "2-digit", minute: "2-digit",
      });
    } catch {
      return iso;
    }
  }

  function fmtVersion(v: string | null): string {
    if (!v) return "—";
    // "20240115_143022" → "Jan 15 2024, 14:30"
    const match = /^(\d{4})(\d{2})(\d{2})_(\d{2})(\d{2})/.exec(v);
    if (!match) return v;
    const [, yr, mo, dy, hr, min] = match;
    const months = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
    return `${months[parseInt(mo,10)-1]} ${parseInt(dy,10)} ${yr}, ${hr}:${min}`;
  }

  onMount(loadMigrations);
</script>

<svelte:head>
  <title>History Diff — {conn?.name ?? "Connection"}</title>
</svelte:head>

<!-- ── Breadcrumb nav ── -->
<div class="breadcrumb-row">
  <a href={backHref} class="back-crumb">
    <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
      <path d="M7.5 2L3 6l4.5 4" stroke="currentColor" stroke-width="1.3"
            stroke-linecap="round" stroke-linejoin="round"/>
    </svg>
    Schema
  </a>
  <span class="crumb-sep">›</span>
  <span class="crumb-current">History Diff</span>
</div>

<div class="page">

  <!-- ── Page header ── -->
  <div class="page-header">
    <div class="page-header__left">
      <div class="page-icon">
        <!-- Timeline icon -->
        <svg width="20" height="20" viewBox="0 0 20 20" fill="none">
          <circle cx="4"  cy="10" r="2.5" stroke="var(--success)"  stroke-width="1.4"/>
          <circle cx="16" cy="10" r="2.5" stroke="var(--brand)"    stroke-width="1.4"/>
          <line   x1="6.5" y1="10" x2="13.5" y2="10"
                  stroke="var(--border-strong)" stroke-width="1.2" stroke-dasharray="2 2"/>
          <path   d="M10 4v3M10 13v3" stroke="var(--text-muted)"
                  stroke-width="1.2" stroke-linecap="round"/>
        </svg>
      </div>
      <div>
        <h1 class="page-title">Migration History Diff</h1>
        <p class="page-sub">
          Pick two points in your migration history and see exactly what changed between them —
          the SQL to apply, the SQL to roll back, and which changes are destructive.
        </p>
      </div>
    </div>

    {#if result}
      <button class="btn-reset" onclick={reset}>
        <svg width="13" height="13" viewBox="0 0 13 13" fill="none">
          <path d="M11 6.5A4.5 4.5 0 1 1 6.5 2M11 2v3H8"
                stroke="currentColor" stroke-width="1.3"
                stroke-linecap="round" stroke-linejoin="round"/>
        </svg>
        New diff
      </button>
    {/if}
  </div>

  <!-- ── Loading state ── -->
  {#if loadingMigs}
    <div class="loading-card">
      <div class="loading-card__spinner">
        <svg width="36" height="36" viewBox="0 0 36 36" fill="none" class="spin">
          <circle cx="18" cy="18" r="14" stroke="var(--border)" stroke-width="2.5"/>
          <path d="M18 4a14 14 0 0 1 14 14"
                stroke="var(--brand)" stroke-width="2.5" stroke-linecap="round"/>
        </svg>
      </div>
      <div>
        <p class="loading-card__title">Loading migration history…</p>
        <p class="loading-card__sub">This only takes a second.</p>
      </div>
    </div>

  <!-- ── Error loading migrations ── -->
  {:else if loadError}
    <div class="error-card">
      <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
        <circle cx="8" cy="8" r="6.5" stroke="var(--error)" stroke-width="1.3"/>
        <path d="M8 5v4M8 10.5v.5" stroke="var(--error)" stroke-width="1.4" stroke-linecap="round"/>
      </svg>
      <div>
        <p class="error-card__title">Couldn't load migrations</p>
        <p class="error-card__msg">{loadError}</p>
      </div>
      <button class="btn-retry" onclick={loadMigrations}>Try again</button>
    </div>

  <!-- ── No applied migrations ── -->
  {:else if appliedMigs.length < 2}
    <div class="empty-card">
      <div class="empty-card__icon">
        <svg width="36" height="36" viewBox="0 0 36 36" fill="none">
          <circle cx="8"  cy="18" r="4.5" stroke="var(--border-strong)" stroke-width="1.4"/>
          <circle cx="28" cy="18" r="4.5" stroke="var(--border-strong)" stroke-width="1.4"/>
          <line x1="12.5" y1="18" x2="23.5" y2="18"
                stroke="var(--border-strong)" stroke-width="1.2" stroke-dasharray="2 2"/>
        </svg>
      </div>
      <h2 class="empty-card__title">Not enough history yet</h2>
      <p class="empty-card__sub">
        You need at least two applied migrations to compare. Right now you have
        {appliedMigs.length === 0 ? "none" : "just one"}.
        Apply a few migrations, then come back.
      </p>
      <a href="/w/{slug}/connections/{connId}/migrations" class="btn-go-migs">
        Go to Migrations →
      </a>
    </div>

  {:else}
    <!-- ── Config panel (shown when no result yet) ── -->
    {#if !result}
      <div class="config-panel">
        <div class="config-panel__head">
          <h2 class="config-panel__title">Choose your range</h2>
          <p class="config-panel__sub">
            "From" is where you start. "To" is where you end up.
            We'll show you everything that happened in between.
          </p>
        </div>

        <div class="config-panel__body">
          <!-- Timeline visual hint -->
          <div class="timeline-hint" aria-hidden="true">
            <div class="tl-dot tl-dot--from" class:tl-dot--set={fromIndex !== null}>
              <span>FROM</span>
            </div>
            <div class="tl-line">
              {#if migsBetween > 0}
                <span class="tl-between-count">{migsBetween} migration{migsBetween !== 1 ? "s" : ""}</span>
              {:else if fromIndex !== null && toIndex !== null}
                <span class="tl-between-empty">Select a wider range</span>
              {/if}
            </div>
            <div class="tl-dot tl-dot--to" class:tl-dot--set={toIndex !== null}>
              <span>TO</span>
            </div>
          </div>

          <!-- Pickers -->
          <div class="pickers">
            <!-- FROM picker -->
            <div class="picker-group">
              <label class="picker-label" for="from-select">
                <span class="picker-label__dot picker-label__dot--from"></span>
                Starting point (From)
              </label>
              <select
                id="from-select"
                class="picker-select"
                bind:value={fromIndex}
                onchange={() => { if (toIndex !== null && fromIndex !== null && fromIndex >= toIndex) toIndex = null; reset(); }}
              >
                <option value={null}>— pick a migration —</option>
                {#each appliedMigs.slice(0, -1) as mig (mig.id)}
                  <option value={mig.order_index}>
                    #{mig.order_index} · {mig.label} ({fmtVersion(mig.version)})
                  </option>
                {/each}
              </select>
              {#if fromMig}
                <div class="picker-preview">
                  <span class="pp-version">{fmtVersion(fromMig.version)}</span>
                  <span class="pp-label">{fromMig.label}</span>
                  <span class="pp-date">{fmtDate(fromMig.applied_at ?? fromMig.created_at)}</span>
                </div>
              {/if}
            </div>

            <!-- Arrow divider -->
            <div class="picker-arrow">
              <svg width="20" height="20" viewBox="0 0 20 20" fill="none">
                <path d="M4 10h12M11 5l5 5-5 5"
                      stroke="var(--border-strong)" stroke-width="1.4"
                      stroke-linecap="round" stroke-linejoin="round"/>
              </svg>
            </div>

            <!-- TO picker -->
            <div class="picker-group">
              <label class="picker-label" for="to-select">
                <span class="picker-label__dot picker-label__dot--to"></span>
                End point (To)
              </label>
              <select
                id="to-select"
                class="picker-select"
                bind:value={toIndex}
                onchange={() => reset()}
              >
                <option value={null}>— pick a migration —</option>
                {#each appliedMigs.filter(m => fromIndex === null || m.order_index > fromIndex) as mig (mig.id)}
                  <option value={mig.order_index}>
                    #{mig.order_index} · {mig.label} ({fmtVersion(mig.version)})
                  </option>
                {/each}
              </select>
              {#if toMig}
                <div class="picker-preview">
                  <span class="pp-version">{fmtVersion(toMig.version)}</span>
                  <span class="pp-label">{toMig.label}</span>
                  <span class="pp-date">{fmtDate(toMig.applied_at ?? toMig.created_at)}</span>
                </div>
              {/if}
            </div>
          </div>

          <!-- Semantic toggle -->
          <div class="semantic-row">
            <label class="semantic-label">
              <input type="checkbox" bind:checked={useSemantic} class="semantic-checkbox"/>
              <div class="semantic-text">
                <span class="semantic-text__title">Semantic diff</span>
                <span class="semantic-text__desc">
                  Groups related changes together (e.g. "added column + index as one unit").
                  Takes a bit longer to compute.
                </span>
              </div>
            </label>
          </div>

          <!-- Validation hint -->
          {#if fromIndex !== null && toIndex !== null && fromIndex >= toIndex}
            <div class="validation-hint">
              <svg width="13" height="13" viewBox="0 0 13 13" fill="none">
                <path d="M6.5 1.5L11 11H2L6.5 1.5z"
                      stroke="var(--warning)" stroke-width="1.1" stroke-linejoin="round"/>
                <path d="M6.5 5v2.5M6.5 9v.5"
                      stroke="var(--warning)" stroke-width="1.1" stroke-linecap="round"/>
              </svg>
              <p>"From" must be earlier than "To". Pick a lower migration number as your starting point.</p>
            </div>
          {/if}

          {#if runError}
            <div class="run-error">
              <svg width="13" height="13" viewBox="0 0 13 13" fill="none">
                <circle cx="6.5" cy="6.5" r="5" stroke="var(--error)" stroke-width="1.1"/>
                <path d="M6.5 4v3M6.5 8.5v.5" stroke="var(--error)" stroke-width="1.2" stroke-linecap="round"/>
              </svg>
              <p>{runError}</p>
            </div>
          {/if}

          <div class="config-actions">
            <button
              class="btn-run"
              onclick={runDiff}
              disabled={!canRun}
            >
              {#if running}
                <svg width="14" height="14" viewBox="0 0 14 14" fill="none" class="spin">
                  <circle cx="7" cy="7" r="5.5" stroke="rgba(255,255,255,0.3)" stroke-width="2"/>
                  <path d="M7 1.5a5.5 5.5 0 0 1 5.5 5.5"
                        stroke="white" stroke-width="2" stroke-linecap="round"/>
                </svg>
                Computing diff…
              {:else}
                <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
                  <path d="M2 5h10M2 9h6" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/>
                  <path d="M9 7l3 2.5-3 2.5V7z" fill="currentColor"/>
                </svg>
                Run diff
                {#if migsBetween > 0}
                  <span class="btn-run__badge">{migsBetween} migration{migsBetween !== 1 ? "s" : ""}</span>
                {/if}
              {/if}
            </button>
            <p class="config-actions__note">Runs instantly — no background job needed.</p>
          </div>
        </div>
      </div>

    <!-- ── Results ── -->
    {:else}
      <!-- Summary bar -->
      <div class="result-summary">
        <div class="result-summary__labels">
          <div class="rs-label rs-label--from">
            <div class="rs-label__dot"></div>
            <div class="rs-label__text">
              <span class="rs-label__tag">From</span>
              <span class="rs-label__version">{fmtVersion(result.from_version)}</span>
            </div>
          </div>
          <div class="rs-arrow">
            <svg width="20" height="20" viewBox="0 0 20 20" fill="none">
              <path d="M4 10h12M12 6l4 4-4 4"
                    stroke="var(--text-muted)" stroke-width="1.4"
                    stroke-linecap="round" stroke-linejoin="round"/>
            </svg>
            <span class="rs-arrow__count">{result.migration_count} migration{result.migration_count !== 1 ? "s" : ""}</span>
          </div>
          <div class="rs-label rs-label--to">
            <div class="rs-label__dot"></div>
            <div class="rs-label__text">
              <span class="rs-label__tag">To</span>
              <span class="rs-label__version">{fmtVersion(result.to_version)}</span>
            </div>
          </div>
        </div>

        <div class="result-summary__stats">
          {#if addedCount > 0}
            <div class="stat-chip stat-chip--add">
              <span class="stat-chip__n">{addedCount}</span>
              <span>Added</span>
            </div>
          {/if}
          {#if droppedCount > 0}
            <div class="stat-chip stat-chip--drop">
              <span class="stat-chip__n">{droppedCount}</span>
              <span>Dropped</span>
            </div>
          {/if}
          {#if alteredCount > 0}
            <div class="stat-chip stat-chip--alter">
              <span class="stat-chip__n">{alteredCount}</span>
              <span>Altered</span>
            </div>
          {/if}
          {#if result.has_destructive_changes}
            <div class="stat-chip stat-chip--destructive">
              <svg width="11" height="11" viewBox="0 0 11 11" fill="none">
                <path d="M5.5 1L10 9.5H1L5.5 1z" stroke="currentColor" stroke-width="1" stroke-linejoin="round"/>
                <path d="M5.5 4.5v2M5.5 8v.5" stroke="currentColor" stroke-width="1" stroke-linecap="round"/>
              </svg>
              Destructive changes
            </div>
          {/if}
        </div>
      </div>

      <!-- Summary text -->
      {#if result.summary}
        <div class="summary-box">
          <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
            <circle cx="7" cy="7" r="5.5" stroke="var(--brand)" stroke-width="1.2"/>
            <path d="M7 5v4M7 3.5v.5" stroke="var(--brand)" stroke-width="1.2" stroke-linecap="round"/>
          </svg>
          <p>{result.summary}</p>
        </div>
      {/if}

      <!-- Destructive warning banner -->
      {#if result.has_destructive_changes && destructiveCount > 0}
        <div class="destructive-banner">
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
            <path d="M8 2L1.5 13.5h13L8 2z"
                  stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/>
            <path d="M8 6.5v3.5M8 11.5v.5"
                  stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>
          </svg>
          <div>
            <p class="destructive-banner__title">
              {destructiveCount} destructive change{destructiveCount !== 1 ? "s" : ""} detected
            </p>
            <p class="destructive-banner__desc">
              These changes remove or alter existing data structures.
              Make sure you have a backup before applying them to production.
            </p>
          </div>
        </div>
      {/if}

      <!-- Main result grid -->
      <div class="result-grid">

        <!-- Left: change list -->
        <div class="change-section">
          <div class="change-section__head">
            <h2 class="change-section__title">
              Schema changes
              <span class="change-section__count">{result.changes.length}</span>
            </h2>
          </div>

          {#if result.changes.length === 0}
            <div class="no-changes">
              <svg width="32" height="32" viewBox="0 0 32 32" fill="none">
                <circle cx="16" cy="16" r="12" stroke="var(--success)" stroke-width="1.5" opacity="0.5"/>
                <path d="M10 16l4 4 8-8" stroke="var(--success)" stroke-width="2"
                      stroke-linecap="round" stroke-linejoin="round"/>
              </svg>
              <p>No schema changes between these two points.</p>
              <p class="no-changes__sub">The database structure is identical.</p>
            </div>
          {:else}
            {#each Object.entries(groupedChanges) as [objType, changes] (objType)}
              <div class="change-group">
                <div class="change-group__head">
                  <span class="change-group__label">{objectTypeLabel(objType)}</span>
                  <span class="change-group__badge">{changes.length}</span>
                </div>
                <div class="change-group__items">
                  {#each changes as c, idx (`${objType}-${idx}`)}
                    {@const kind = changeKind(c)}
                    {@const name = changeObjectName(c)}
                    {@const table = changeTableName(c)}
                    {@const detail = changeDetail(c)}
                    {@const destructive = changeIsDestructive(c)}
                    <div
                      class="change-item"
                      class:change-item--destructive={destructive}
                    >
                      <div class="change-item__left">
                        <span
                          class="change-kind"
                          style="color:{kindColor(kind)};background:color-mix(in oklab,{kindColor(kind)} 12%,transparent);border-color:color-mix(in oklab,{kindColor(kind)} 25%,transparent)"
                        >
                          {kindLabel(kind)}
                        </span>
                        <div class="change-names">
                          {#if table}
                            <span class="change-table">{table}.</span>
                          {/if}
                          <span class="change-name">{name}</span>
                        </div>
                      </div>
                      <div class="change-item__right">
                        {#if destructive}
                          <span class="destructive-tag">
                            <svg width="9" height="9" viewBox="0 0 9 9" fill="none">
                              <path d="M4.5 1L8 8H1L4.5 1z" stroke="currentColor"
                                    stroke-width="0.9" stroke-linejoin="round"/>
                            </svg>
                            Destructive
                          </span>
                        {/if}
                        {#if detail}
                          <span class="change-detail" title={detail}>{detail}</span>
                        {/if}
                      </div>
                    </div>
                  {/each}
                </div>
              </div>
            {/each}
          {/if}
        </div>

        <!-- Right: SQL panel -->
        <div class="sql-section">
          <div class="sql-section__tabs">
            <button
              class="sql-tab {sqlTab === 'up' ? 'sql-tab--active' : ''}"
              onclick={() => (sqlTab = "up")}
            >
              <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
                <path d="M6 10V2M2 6l4-4 4 4" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"/>
              </svg>
              Apply (UP)
            </button>
            <button
              class="sql-tab {sqlTab === 'down' ? 'sql-tab--active' : ''}"
              onclick={() => (sqlTab = "down")}
            >
              <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
                <path d="M6 2v8M2 6l4 4 4-4" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"/>
              </svg>
              Rollback (DOWN)
            </button>
            <div class="sql-tabs__spacer"></div>
            <button
              class="sql-copy-btn"
              onclick={() => copySql(sqlTab)}
              title="Copy SQL"
            >
              {#if (sqlTab === "up" && copiedUp) || (sqlTab === "down" && copiedDown)}
                <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
                  <path d="M2 6l3 3 5-5" stroke="var(--success)" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>
                </svg>
                Copied!
              {:else}
                <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
                  <rect x="4" y="4" width="6.5" height="6.5" rx="1" stroke="currentColor" stroke-width="1"/>
                  <path d="M4 3.5V2.5A1 1 0 0 1 5 1.5H9.5A1 1 0 0 1 10.5 2.5V7a1 1 0 0 1-1 1H8.5"
                        stroke="currentColor" stroke-width="1" stroke-linecap="round"/>
                </svg>
                Copy SQL
              {/if}
            </button>
          </div>

          <div class="sql-block-wrap">
            {#if sqlTab === "up"}
              {#if result.up_sql}
                <pre class="sql-block">{result.up_sql}</pre>
              {:else}
                <div class="sql-empty">No UP SQL generated.</div>
              {/if}
            {:else}
              {#if result.down_sql}
                <pre class="sql-block">{result.down_sql}</pre>
              {:else}
                <div class="sql-empty">No DOWN SQL generated for this range.</div>
              {/if}
            {/if}
          </div>

          <!--
            Save-as-migration entry point (surface map § 4.5, task 28).
            Opens `MigrationSaveChangeModal` with the diff's up/down SQL and
            change list. The old "Go to Migrations →" hint pointed the user
            away without carrying the SQL over; the modal replaces it with
            an in-place validate → create flow.
          -->
          <div class="sql-hint">
            <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
              <circle cx="6" cy="6" r="4.5" stroke="var(--brand)" stroke-width="1"/>
              <path d="M6 5v3M6 3.5v.5" stroke="var(--brand)" stroke-width="1" stroke-linecap="round"/>
            </svg>
            <p>Turn this range into a reviewable migration.</p>
            <button
              type="button"
              class="sql-hint__cta"
              onclick={openCreateMigrationFromDiff}
              disabled={!result.up_sql}
            >
              Create migration from this diff
            </button>
          </div>
        </div>
      </div>
    {/if}

    <!-- ── Migration timeline strip (always visible after loaded) ── -->
    {#if !result}
      <div class="timeline-strip">
        <div class="timeline-strip__head">
          <h3 class="timeline-strip__title">Applied migrations ({appliedMigs.length})</h3>
          <a href="/w/{slug}/connections/{connId}/migrations" class="timeline-strip__link">
            View all →
          </a>
        </div>
        <div class="timeline-strip__list">
          {#each appliedMigs.slice(-10).reverse() as mig (mig.id)}
            {@const isFrom = fromIndex === mig.order_index}
            {@const isTo   = toIndex   === mig.order_index}
            {@const inRange = fromIndex !== null && toIndex !== null
                && mig.order_index > fromIndex && mig.order_index <= toIndex}
            <div
              class="tl-item"
              class:tl-item--from={isFrom}
              class:tl-item--to={isTo}
              class:tl-item--in-range={inRange && !isFrom && !isTo}
            >
              <div class="tl-item__dot"></div>
              <div class="tl-item__body">
                <span class="tl-item__label">{mig.label}</span>
                <span class="tl-item__meta">
                  #{mig.order_index} · {fmtVersion(mig.version)}
                </span>
              </div>
              {#if isFrom}
                <span class="tl-item__tag tl-item__tag--from">FROM</span>
              {:else if isTo}
                <span class="tl-item__tag tl-item__tag--to">TO</span>
              {/if}
            </div>
          {/each}
        </div>
        {#if appliedMigs.length > 10}
          <p class="timeline-strip__more">
            Showing last 10 of {appliedMigs.length} migrations.
            All are available in the pickers above.
          </p>
        {/if}
      </div>
    {/if}
  {/if}

</div>

{#if saveChangeRequest}
  {@const request = saveChangeRequest}
  <MigrationSaveChangeModal
    payload={request}
    fetchers={migrationSaveChangeFetchers}
    onSuccess={handleSaveChangeSuccess}
    onClose={closeSaveChangeRequest}
  />
{/if}

<style>
  /* ── Breadcrumb ── */
  .breadcrumb-row {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 0.75rem;
    color: var(--text-muted);
    padding: 0 1.5rem;
    padding-bottom: 0;
    padding-top: 1.25rem;
  }

  .back-crumb {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    color: var(--brand);
    text-decoration: none;
    font-weight: 500;
    transition: color 0.15s;
  }
  .back-crumb:hover { color: var(--brand-hover); }

  .crumb-sep { opacity: 0.4; }
  .crumb-current { color: var(--text-secondary); }

  /* ── Page shell ── */
  .page {
    max-width: 1200px;
    margin: 0 auto;
    padding: 1.25rem 1.5rem 4rem;
    display: flex;
    flex-direction: column;
    gap: 1.25rem;
  }

  /* ── Page header ── */
  .page-header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 1rem;
    flex-wrap: wrap;
  }

  .page-header__left {
    display: flex;
    align-items: flex-start;
    gap: 0.875rem;
  }

  .page-icon {
    width: 44px;
    height: 44px;
    border-radius: 11px;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }

  .page-title {
    font-size: 1.25rem;
    font-weight: 700;
    color: var(--text-primary);
    margin: 0 0 4px;
    letter-spacing: -0.02em;
  }

  .page-sub {
    font-size: 0.8125rem;
    color: var(--text-secondary);
    margin: 0;
    line-height: 1.6;
    max-width: 52ch;
  }

  .btn-reset {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 0.4375rem 0.875rem;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    font-size: 0.8125rem;
    font-weight: 500;
    color: var(--text-secondary);
    cursor: pointer;
    font-family: var(--font-sans);
    transition: border-color 0.15s, color 0.15s;
    flex-shrink: 0;
  }
  .btn-reset:hover { border-color: var(--border-strong); color: var(--text-primary); }

  /* ── Loading card ── */
  .loading-card {
    display: flex;
    align-items: center;
    gap: 1.25rem;
    padding: 2rem 1.5rem;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-xl);
  }

  .loading-card__title {
    font-size: 0.9375rem;
    font-weight: 600;
    color: var(--text-primary);
    margin: 0 0 3px;
  }

  .loading-card__sub {
    font-size: 0.8125rem;
    color: var(--text-muted);
    margin: 0;
  }

  /* ── Error card ── */
  .error-card {
    display: flex;
    align-items: flex-start;
    gap: 1rem;
    padding: 1.25rem;
    background: var(--error-subtle);
    border: 1px solid var(--error-border);
    border-radius: var(--radius-lg);
    flex-wrap: wrap;
  }

  .error-card__title {
    font-size: 0.9375rem;
    font-weight: 600;
    color: var(--error);
    margin: 0 0 3px;
  }

  .error-card__msg {
    font-size: 0.8125rem;
    color: var(--text-secondary);
    margin: 0;
  }

  .btn-retry {
    padding: 0.375rem 0.875rem;
    background: none;
    border: 1px solid var(--error-border);
    border-radius: var(--radius-md);
    font-size: 0.8125rem;
    color: var(--error);
    cursor: pointer;
    font-family: var(--font-sans);
    margin-left: auto;
  }

  /* ── Empty card ── */
  .empty-card {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.875rem;
    padding: 4rem 2rem;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-xl);
    text-align: center;
  }

  .empty-card__icon { opacity: 0.5; }

  .empty-card__title {
    font-size: 1.0625rem;
    font-weight: 700;
    color: var(--text-primary);
    margin: 0;
  }

  .empty-card__sub {
    font-size: 0.875rem;
    color: var(--text-muted);
    max-width: 34ch;
    line-height: 1.6;
    margin: 0;
  }

  .btn-go-migs {
    padding: 0.5rem 1.25rem;
    background: var(--brand-subtle);
    color: var(--brand);
    border: 1px solid var(--brand-border);
    border-radius: var(--radius-md);
    font-size: 0.875rem;
    font-weight: 600;
    text-decoration: none;
    transition: background 0.15s;
  }
  .btn-go-migs:hover { background: color-mix(in oklab, var(--brand) 15%, transparent); }

  /* ── Config panel ── */
  .config-panel {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-xl);
    overflow: hidden;
  }

  .config-panel__head {
    padding: 1.25rem 1.5rem;
    border-bottom: 1px solid var(--border);
    background: var(--surface-subtle);
  }

  .config-panel__title {
    font-size: 1rem;
    font-weight: 600;
    color: var(--text-primary);
    margin: 0 0 4px;
  }

  .config-panel__sub {
    font-size: 0.8125rem;
    color: var(--text-secondary);
    margin: 0;
    line-height: 1.5;
  }

  .config-panel__body {
    padding: 1.5rem;
    display: flex;
    flex-direction: column;
    gap: 1.5rem;
  }

  /* ── Timeline visual ── */
  .timeline-hint {
    display: flex;
    align-items: center;
    gap: 0;
  }

  .tl-dot {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 4px;
    flex-shrink: 0;
  }

  .tl-dot::before {
    content: "";
    width: 14px;
    height: 14px;
    border-radius: 50%;
    border: 2px solid var(--border-strong);
    background: var(--surface);
    transition: border-color 0.2s, background 0.2s;
  }

  .tl-dot--from.tl-dot--set::before {
    border-color: var(--success);
    background: color-mix(in oklab, var(--success) 15%, transparent);
  }

  .tl-dot--to.tl-dot--set::before {
    border-color: var(--brand);
    background: color-mix(in oklab, var(--brand) 15%, transparent);
  }

  .tl-dot span {
    font-size: 0.5625rem;
    font-weight: 700;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: var(--text-muted);
  }

  .tl-dot--from.tl-dot--set span { color: var(--success); }
  .tl-dot--to.tl-dot--set span { color: var(--brand); }

  .tl-line {
    flex: 1;
    height: 2px;
    background: var(--border);
    margin: 0 0.625rem;
    position: relative;
    top: -8px;
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .tl-between-count {
    font-size: 0.6875rem;
    font-weight: 600;
    color: var(--brand);
    background: var(--surface);
    padding: 2px 8px;
    border-radius: 999px;
    border: 1px solid var(--brand-border);
    white-space: nowrap;
  }

  .tl-between-empty {
    font-size: 0.6875rem;
    color: var(--text-muted);
    background: var(--surface);
    padding: 2px 8px;
    white-space: nowrap;
  }

  /* ── Pickers ── */
  .pickers {
    display: grid;
    grid-template-columns: 1fr auto 1fr;
    gap: 1rem;
    align-items: start;
  }

  .picker-group {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .picker-label {
    display: flex;
    align-items: center;
    gap: 7px;
    font-size: 0.8125rem;
    font-weight: 500;
    color: var(--text-secondary);
  }

  .picker-label__dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    flex-shrink: 0;
  }

  .picker-label__dot--from { background: var(--success); }
  .picker-label__dot--to   { background: var(--brand); }

  .picker-select {
    width: 100%;
    padding: 0.5625rem 0.75rem;
    font-family: var(--font-sans);
    font-size: 0.8125rem;
    color: var(--text-primary);
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    outline: none;
    cursor: pointer;
    transition: border-color 0.15s;
  }
  .picker-select:focus { border-color: var(--brand); }

  .picker-preview {
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding: 0.5rem 0.75rem;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    animation: fade-in 0.15s ease both;
  }

  .pp-version {
    font-family: var(--font-mono);
    font-size: 0.75rem;
    font-weight: 600;
    color: var(--text-primary);
  }

  .pp-label {
    font-size: 0.8125rem;
    color: var(--text-secondary);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .pp-date {
    font-size: 0.6875rem;
    color: var(--text-muted);
  }

  .picker-arrow {
    display: flex;
    align-items: center;
    justify-content: center;
    padding-top: 28px;
    color: var(--text-muted);
  }

  /* ── Semantic row ── */
  .semantic-row {
    padding: 0.875rem 1rem;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
  }

  .semantic-label {
    display: flex;
    align-items: flex-start;
    gap: 10px;
    cursor: pointer;
  }

  .semantic-checkbox {
    margin-top: 2px;
    flex-shrink: 0;
    accent-color: var(--brand);
  }

  .semantic-text { display: flex; flex-direction: column; gap: 2px; }

  .semantic-text__title {
    font-size: 0.875rem;
    font-weight: 500;
    color: var(--text-primary);
  }

  .semantic-text__desc {
    font-size: 0.8125rem;
    color: var(--text-muted);
    line-height: 1.5;
  }

  /* ── Validation/error hints ── */
  .validation-hint,
  .run-error {
    display: flex;
    align-items: flex-start;
    gap: 8px;
    padding: 0.625rem 0.875rem;
    border-radius: var(--radius-md);
    font-size: 0.8125rem;
    line-height: 1.5;
  }

  .validation-hint {
    background: var(--warning-subtle);
    border: 1px solid var(--warning-border);
    color: var(--text-secondary);
  }

  .run-error {
    background: var(--error-subtle);
    border: 1px solid var(--error-border);
    color: var(--error);
  }

  .validation-hint svg, .run-error svg { flex-shrink: 0; margin-top: 1px; }
  .validation-hint p, .run-error p { margin: 0; }

  /* ── Config actions ── */
  .config-actions {
    display: flex;
    align-items: center;
    gap: 1rem;
    flex-wrap: wrap;
  }

  .btn-run {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    padding: 0.5625rem 1.5rem;
    background: var(--brand);
    color: #fff;
    border: none;
    border-radius: var(--radius-md);
    font-size: 0.9375rem;
    font-weight: 700;
    cursor: pointer;
    font-family: var(--font-sans);
    transition: background 0.15s, transform 0.12s;
    box-shadow: 0 2px 12px color-mix(in oklab, var(--brand) 35%, transparent);
  }
  .btn-run:hover:not(:disabled) { background: var(--brand-hover); transform: translateY(-1px); }
  .btn-run:disabled { opacity: 0.5; cursor: not-allowed; transform: none; box-shadow: none; }

  .btn-run__badge {
    font-size: 0.625rem;
    font-weight: 700;
    background: rgba(255,255,255,0.2);
    border-radius: 999px;
    padding: 1px 7px;
    text-transform: uppercase;
    letter-spacing: 0.04em;
  }

  .config-actions__note {
    font-size: 0.75rem;
    color: var(--text-muted);
    margin: 0;
  }

  /* ── Result summary bar ── */
  .result-summary {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    padding: 1rem 1.25rem;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
    flex-wrap: wrap;
  }

  .result-summary__labels {
    display: flex;
    align-items: center;
    gap: 0.875rem;
    flex-wrap: wrap;
  }

  .rs-label {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .rs-label__dot {
    width: 10px;
    height: 10px;
    border-radius: 50%;
    flex-shrink: 0;
  }
  .rs-label--from .rs-label__dot { background: var(--success); }
  .rs-label--to   .rs-label__dot { background: var(--brand); }

  .rs-label__text {
    display: flex;
    flex-direction: column;
    gap: 1px;
  }

  .rs-label__tag {
    font-size: 0.5625rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.08em;
    color: var(--text-muted);
  }
  .rs-label--from .rs-label__tag { color: var(--success); }
  .rs-label--to   .rs-label__tag { color: var(--brand); }

  .rs-label__version {
    font-family: var(--font-mono);
    font-size: 0.8125rem;
    font-weight: 600;
    color: var(--text-primary);
  }

  .rs-arrow {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 2px;
    color: var(--text-muted);
  }

  .rs-arrow__count {
    font-size: 0.625rem;
    color: var(--text-muted);
    white-space: nowrap;
  }

  .result-summary__stats {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    flex-wrap: wrap;
  }

  .stat-chip {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 3px 10px;
    border-radius: 999px;
    font-size: 0.75rem;
    font-weight: 500;
    border: 1px solid;
  }

  .stat-chip__n {
    font-family: var(--font-mono);
    font-size: 0.8125rem;
    font-weight: 700;
  }

  .stat-chip--add {
    color: var(--success);
    background: var(--success-subtle);
    border-color: var(--success-border);
  }
  .stat-chip--drop {
    color: var(--error);
    background: var(--error-subtle);
    border-color: var(--error-border);
  }
  .stat-chip--alter {
    color: var(--warning);
    background: var(--warning-subtle);
    border-color: var(--warning-border);
  }
  .stat-chip--destructive {
    color: var(--error);
    background: var(--error-subtle);
    border-color: var(--error-border);
    font-weight: 700;
    font-size: 0.6875rem;
    text-transform: uppercase;
    letter-spacing: 0.03em;
  }

  /* ── Summary box ── */
  .summary-box {
    display: flex;
    align-items: flex-start;
    gap: 8px;
    padding: 0.75rem 1rem;
    background: var(--brand-subtle);
    border: 1px solid var(--brand-border);
    border-radius: var(--radius-md);
    font-size: 0.8125rem;
    color: var(--text-secondary);
  }
  .summary-box svg { flex-shrink: 0; margin-top: 1px; }
  .summary-box p { margin: 0; line-height: 1.5; }

  /* ── Destructive banner ── */
  .destructive-banner {
    display: flex;
    align-items: flex-start;
    gap: 10px;
    padding: 0.875rem 1.125rem;
    background: color-mix(in oklab, var(--error) 7%, var(--surface));
    border: 1px solid var(--error-border);
    border-radius: var(--radius-lg);
    color: var(--error);
  }

  .destructive-banner svg { flex-shrink: 0; margin-top: 2px; }

  .destructive-banner__title {
    font-size: 0.9375rem;
    font-weight: 600;
    margin: 0 0 3px;
  }

  .destructive-banner__desc {
    font-size: 0.8125rem;
    color: var(--text-secondary);
    margin: 0;
    line-height: 1.5;
  }

  /* ── Result grid ── */
  .result-grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 1.25rem;
    align-items: start;
  }

  /* ── Change section (left) ── */
  .change-section {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-xl);
    overflow: hidden;
  }

  .change-section__head {
    padding: 0.875rem 1.125rem;
    border-bottom: 1px solid var(--border);
    background: var(--surface-subtle);
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .change-section__title {
    font-size: 0.9375rem;
    font-weight: 600;
    color: var(--text-primary);
    margin: 0;
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .change-section__count {
    font-family: var(--font-mono);
    font-size: 0.75rem;
    background: var(--surface);
    border: 1px solid var(--border);
    padding: 1px 7px;
    border-radius: 999px;
    color: var(--text-muted);
  }

  .no-changes {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.5rem;
    padding: 3rem 1.5rem;
    text-align: center;
    color: var(--text-muted);
    font-size: 0.875rem;
  }

  .no-changes p { margin: 0; }
  .no-changes__sub { font-size: 0.8125rem; }

  .change-group {
    border-bottom: 1px solid var(--border);
  }

  .change-group:last-child { border-bottom: none; }

  .change-group__head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 0.5rem 1.125rem;
    background: color-mix(in oklab, var(--surface-subtle) 60%, var(--surface));
  }

  .change-group__label {
    font-size: 0.6875rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.07em;
    color: var(--text-muted);
  }

  .change-group__badge {
    font-family: var(--font-mono);
    font-size: 0.6875rem;
    background: var(--surface);
    border: 1px solid var(--border);
    padding: 1px 6px;
    border-radius: 999px;
    color: var(--text-muted);
  }

  .change-group__items {
    display: flex;
    flex-direction: column;
  }

  .change-item {
    display: flex;
    align-items: flex-start;
    flex-wrap: wrap;
    gap: 0.5rem;
    padding: 0.5rem 1.125rem;
    border-bottom: 1px solid var(--border);
    transition: background 0.12s;
  }

  .change-item:last-child { border-bottom: none; }
  .change-item:hover { background: var(--surface-subtle); }

  .change-item--destructive {
    border-left: 3px solid var(--error);
  }

  .change-item__left {
    display: flex;
    align-items: center;
    gap: 7px;
    flex: 1;
    min-width: 0;
    flex-wrap: wrap;
  }

  .change-kind {
    font-size: 0.5625rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    padding: 2px 6px;
    border-radius: 3px;
    border: 1px solid;
    flex-shrink: 0;
  }

  .change-names {
    display: flex;
    align-items: baseline;
    min-width: 0;
    overflow: hidden;
  }

  .change-table {
    font-family: var(--font-mono);
    font-size: 0.75rem;
    color: var(--text-muted);
    flex-shrink: 0;
  }

  .change-name {
    font-family: var(--font-mono);
    font-size: 0.8125rem;
    font-weight: 600;
    color: var(--text-primary);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .change-item__right {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-wrap: wrap;
    flex-shrink: 0;
  }

  .destructive-tag {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    font-size: 0.5625rem;
    font-weight: 700;
    color: var(--error);
    text-transform: uppercase;
    letter-spacing: 0.05em;
  }

  .change-detail {
    font-size: 0.6875rem;
    color: var(--text-muted);
    font-family: var(--font-mono);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    max-width: 160px;
  }

  /* ── SQL section (right) ── */
  .sql-section {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-xl);
    overflow: hidden;
    position: sticky;
    top: 1.5rem;
  }

  .sql-section__tabs {
    display: flex;
    align-items: center;
    gap: 0;
    border-bottom: 1px solid var(--border);
    background: var(--surface-subtle);
    padding: 0 0.75rem;
  }

  .sql-tab {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 0.625rem 0.75rem;
    font-size: 0.8125rem;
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

  .sql-tab:hover { color: var(--text-primary); }

  .sql-tab--active {
    color: var(--brand);
    border-bottom-color: var(--brand);
    font-weight: 600;
  }

  .sql-tabs__spacer { flex: 1; }

  .sql-copy-btn {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 4px 10px;
    background: none;
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    font-size: 0.75rem;
    font-weight: 500;
    color: var(--text-muted);
    cursor: pointer;
    font-family: var(--font-sans);
    transition: color 0.12s, border-color 0.12s;
  }
  .sql-copy-btn:hover { color: var(--text-primary); border-color: var(--border-strong); }

  .sql-block-wrap {
    max-height: 520px;
    overflow-y: auto;
  }

  .sql-block {
    font-family: var(--font-mono);
    font-size: 0.75rem;
    line-height: 1.7;
    color: var(--text-primary);
    background: var(--surface);
    margin: 0;
    padding: 1rem 1.25rem;
    overflow-x: auto;
    white-space: pre;
    tab-size: 2;
  }

  .sql-empty {
    padding: 2.5rem;
    text-align: center;
    font-size: 0.875rem;
    color: var(--text-muted);
  }

  .sql-hint {
    display: flex;
    align-items: flex-start;
    gap: 7px;
    padding: 0.75rem 1.125rem;
    border-top: 1px solid var(--border);
    font-size: 0.75rem;
    color: var(--text-muted);
    background: var(--surface-subtle);
  }

  .sql-hint svg { flex-shrink: 0; margin-top: 1px; }
  .sql-hint p { margin: 0; line-height: 1.5; }

  .sql-hint__cta {
    margin-left: auto;
    padding: 0.375rem 0.75rem;
    font-size: 0.75rem;
    font-weight: 600;
    color: #fff;
    background: var(--brand);
    border: 1px solid var(--brand);
    border-radius: var(--radius-md, 6px);
    cursor: pointer;
    transition: background 0.12s;
    white-space: nowrap;
  }
  .sql-hint__cta:hover:not(:disabled) { background: var(--brand-hover); }
  .sql-hint__cta:disabled { opacity: 0.5; cursor: not-allowed; }

  /* ── Timeline strip ── */
  .timeline-strip {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-xl);
    overflow: hidden;
  }

  .timeline-strip__head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 0.875rem 1.25rem;
    border-bottom: 1px solid var(--border);
    background: var(--surface-subtle);
  }

  .timeline-strip__title {
    font-size: 0.875rem;
    font-weight: 600;
    color: var(--text-primary);
    margin: 0;
  }

  .timeline-strip__link {
    font-size: 0.75rem;
    color: var(--brand);
    text-decoration: none;
    font-weight: 500;
    transition: color 0.12s;
  }
  .timeline-strip__link:hover { color: var(--brand-hover); }

  .timeline-strip__list {
    display: flex;
    flex-direction: column;
  }

  .tl-item {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 0.625rem 1.25rem;
    border-bottom: 1px solid var(--border);
    transition: background 0.12s;
    position: relative;
  }

  .tl-item:last-child { border-bottom: none; }
  .tl-item:hover { background: var(--surface-subtle); }

  .tl-item--from {
    background: color-mix(in oklab, var(--success) 5%, var(--surface));
    border-left: 3px solid var(--success);
  }

  .tl-item--to {
    background: color-mix(in oklab, var(--brand) 5%, var(--surface));
    border-left: 3px solid var(--brand);
  }

  .tl-item--in-range {
    background: color-mix(in oklab, var(--brand) 3%, var(--surface));
  }

  .tl-item__dot {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: var(--border-strong);
    flex-shrink: 0;
    transition: background 0.15s;
  }

  .tl-item--from .tl-item__dot  { background: var(--success); }
  .tl-item--to   .tl-item__dot  { background: var(--brand); }
  .tl-item--in-range .tl-item__dot { background: color-mix(in oklab, var(--brand) 50%, var(--border-strong)); }

  .tl-item__body {
    flex: 1;
    min-width: 0;
  }

  .tl-item__label {
    display: block;
    font-size: 0.8125rem;
    font-weight: 500;
    color: var(--text-primary);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .tl-item__meta {
    display: block;
    font-size: 0.6875rem;
    font-family: var(--font-mono);
    color: var(--text-muted);
    margin-top: 1px;
  }

  .tl-item__tag {
    font-size: 0.5625rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.07em;
    padding: 2px 6px;
    border-radius: 999px;
    border: 1px solid;
    flex-shrink: 0;
  }

  .tl-item__tag--from {
    color: var(--success);
    background: var(--success-subtle);
    border-color: var(--success-border);
  }

  .tl-item__tag--to {
    color: var(--brand);
    background: var(--brand-subtle);
    border-color: var(--brand-border);
  }

  .timeline-strip__more {
    font-size: 0.75rem;
    color: var(--text-muted);
    padding: 0.5rem 1.25rem;
    margin: 0;
    border-top: 1px solid var(--border);
    text-align: center;
  }

  /* ── Animations ── */
  @keyframes spin { to { transform: rotate(360deg); } }
  .spin { animation: spin 1s linear infinite; }

  @keyframes fade-in {
    from { opacity: 0; transform: translateY(-4px); }
    to   { opacity: 1; transform: translateY(0); }
  }

  /* ── Responsive ── */
  @media (max-width: 900px) {
    .result-grid { grid-template-columns: 1fr; }
    .sql-section { position: static; }
    .pickers { grid-template-columns: 1fr; }
    .picker-arrow { padding-top: 0; transform: rotate(90deg); }
  }

  @media (max-width: 640px) {
    .page { padding: 1rem; }
    .breadcrumb-row { padding: 1rem 1rem 0; }
    .config-panel__body { padding: 1rem; }
    .result-summary { flex-direction: column; align-items: flex-start; }
  }
</style>