<!-- src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/migrations/promotion/+page.svelte -->
<script lang="ts">
  import { page } from "$app/stores";
  import { onMount } from "svelte";
  import { createCalyphantApi } from "$lib/api";
  import { readAccessToken } from "$lib/utils/auth-cookies";
  import { toast } from "$lib/stores/toast.svelte";
  import { workspaceScopedStatusMessage } from "$lib/utils/workspace-api-errors";
  import type {
    MigrationEnvironmentKind,
    MigrationEnvironmentResponse,
    MigrationPromotionRunResponse,
    MigrationSeriesResponse,
  } from "$lib/api";
  import { failureMessage, newIdempotencyKey } from "../shared";

  const api = createCalyphantApi({
    getAccessToken: () => readAccessToken(),
  });

  const conn = $derived($page.data?.connection);
  const slug = $derived($page.data?.workspaceSlug as string);
  const connId = $derived($page.data?.connectionId as string);
  const isReadOnly = $derived(conn?.capabilities?.privileges?.is_read_only === true);

  function scopedToast(status: number | undefined, title: string, msg?: string) {
    const s = workspaceScopedStatusMessage(status);
    if (s) toast.error(s.title, s.message);
    else toast.error(title, msg);
  }

  const ENV_KINDS: MigrationEnvironmentKind[] = ["development", "staging", "production", "custom"];

  // ─── Environments ─────────────────────────────────────────────────────
  let envLoading = $state(true);
  let environments = $state<MigrationEnvironmentResponse[]>([]);
  let showCreateEnv = $state(false);
  let envName = $state("");
  let envKind = $state<MigrationEnvironmentKind>("staging");
  let envPromotionOrder = $state(1);
  let envRequiresApproval = $state(false);
  let envRequiresBackup = $state(false);
  let savingEnv = $state(false);
  let editingEnv = $state<MigrationEnvironmentResponse | null>(null);

  async function loadEnvironments() {
    envLoading = true;
    try {
      const r = await api.engine.migrations.listEnvironments();
      if (r.ok) environments = r.data.items.filter((e) => e.connection_id === connId);
      else scopedToast(r.meta.status, "Couldn't load environments", failureMessage(r));
    } catch {
      toast.error("Network error");
    } finally {
      envLoading = false;
    }
  }

  function resetEnvForm() {
    envName = ""; envKind = "staging"; envPromotionOrder = 1;
    envRequiresApproval = false; envRequiresBackup = false;
    editingEnv = null;
  }

  function startEditEnv(e: MigrationEnvironmentResponse) {
    editingEnv = e;
    envName = e.name;
    envKind = e.kind;
    envPromotionOrder = e.promotion_order;
    envRequiresApproval = e.requires_approval;
    envRequiresBackup = e.requires_backup;
    showCreateEnv = true;
  }

  async function saveEnv() {
    if (!envName.trim()) return;
    savingEnv = true;
    try {
      const r = editingEnv
        ? await api.engine.migrations.updateEnvironment(editingEnv.id, {
            name: envName.trim(),
            kind: envKind,
            promotion_order: envPromotionOrder,
            requires_approval: envRequiresApproval,
            requires_backup: envRequiresBackup,
          })
        : await api.engine.migrations.createEnvironment({
            connection_id: connId,
            name: envName.trim(),
            kind: envKind,
            promotion_order: envPromotionOrder,
            requires_approval: envRequiresApproval,
            requires_backup: envRequiresBackup,
          });
      if (r.ok) {
        toast.success(editingEnv ? "Environment updated" : "Environment created");
        showCreateEnv = false;
        resetEnvForm();
        await loadEnvironments();
      } else {
        scopedToast(r.meta.status, "Save failed", failureMessage(r));
      }
    } catch {
      toast.error("Network error");
    } finally {
      savingEnv = false;
    }
  }

  // ─── Series (for wizard source picker) ───────────────────────────────
  let series = $state<MigrationSeriesResponse[]>([]);

  async function loadSeries() {
    const r = await api.engine.migrations.listSeries(connId, { limit: 200 });
    if (r.ok) series = r.data.items;
  }

  // ─── Promotion wizard ─────────────────────────────────────────────────
  type WizardStep = "select" | "drift" | "review" | "done";
  let wizardOpen = $state(false);
  let wizardStep = $state<WizardStep>("select");
  let wizardSourceSeriesId = $state("");
  let wizardTargetConnectionId = $state("");
  let wizardMigrationScope = $state<"all" | "specific">("all");
  let wizardMigrationIds = $state("");
  let wizardBusy = $state(false);
  let run = $state<MigrationPromotionRunResponse | null>(null);

  function openWizard() {
    wizardOpen = true;
    wizardStep = "select";
    wizardSourceSeriesId = "";
    wizardTargetConnectionId = "";
    wizardMigrationScope = "all";
    wizardMigrationIds = "";
    run = null;
    if (series.length === 0) void loadSeries();
  }

  async function createRun() {
    if (!wizardSourceSeriesId || !wizardTargetConnectionId.trim()) return;
    wizardBusy = true;
    try {
      const r = await api.engine.migrations.createPromotionRun(connId, wizardSourceSeriesId, {
        target_connection_id: wizardTargetConnectionId.trim(),
        migration_ids: wizardMigrationScope === "specific"
          ? wizardMigrationIds.split(",").map((s) => s.trim()).filter(Boolean)
          : null,
      });
      if (r.ok) {
        run = r.data;
        wizardStep = "drift";
        toast.success("Promotion run created");
      } else {
        scopedToast(r.meta.status, "Couldn't create promotion run", failureMessage(r));
      }
    } catch {
      toast.error("Network error");
    } finally {
      wizardBusy = false;
    }
  }

  async function runDriftCheck() {
    if (!run) return;
    wizardBusy = true;
    try {
      const r = await api.engine.migrations.runDriftCheck(run.id, {});
      if (r.ok) {
        run = r.data;
        toast.success("Drift check complete");
        wizardStep = "review";
      } else {
        scopedToast(r.meta.status, "Drift check failed", failureMessage(r));
      }
    } catch {
      toast.error("Network error");
    } finally {
      wizardBusy = false;
    }
  }

  async function importRun() {
    if (!run) return;
    wizardBusy = true;
    try {
      const r = await api.engine.migrations.importPromotionRun(run.id, {});
      if (r.ok) { run = r.data; toast.success("Bundle staged on target"); }
      else scopedToast(r.meta.status, "Import failed", failureMessage(r));
    } catch {
      toast.error("Network error");
    } finally {
      wizardBusy = false;
    }
  }

  async function applyRun() {
    if (!run) return;
    wizardBusy = true;
    try {
      const r = await api.engine.migrations.applyPromotionRun(run.id, {
        idempotency_key: newIdempotencyKey(),
      });
      if (r.ok) {
        run = r.data;
        wizardStep = "done";
        toast.success("Promotion applied");
      } else {
        scopedToast(r.meta.status, "Apply failed", failureMessage(r));
      }
    } catch {
      toast.error("Network error");
    } finally {
      wizardBusy = false;
    }
  }

  async function cancelRun() {
    if (!run) return;
    wizardBusy = true;
    try {
      const r = await api.engine.migrations.cancelPromotionRun(run.id);
      if (r.ok) { run = r.data; toast.info("Promotion cancelled"); wizardOpen = false; }
      else scopedToast(r.meta.status, "Cancel failed", failureMessage(r));
    } catch {
      toast.error("Network error");
    } finally {
      wizardBusy = false;
    }
  }

  async function downloadBundle() {
    if (!run) return;
    try {
      const r = await api.engine.migrations.getPromotionBundle(run.id);
      if (r.ok) {
        const blob = new Blob([JSON.stringify(r.data.bundle, null, 2)], { type: "application/json" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `promotion-bundle-${run.id.slice(0, 8)}.json`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 0);
      } else {
        scopedToast(r.meta.status, "Couldn't fetch bundle", failureMessage(r));
      }
    } catch {
      toast.error("Network error");
    }
  }

  function pretty(value: unknown): string {
    try { return JSON.stringify(value, null, 2); } catch { return String(value); }
  }

  function hasEntries(value: unknown): boolean {
    return !!value && typeof value === "object" && Object.keys(value as object).length > 0;
  }

  onMount(loadEnvironments);
</script>

<svelte:head>
  <title>Promotion — {conn?.name ?? "Connection"}</title>
</svelte:head>

<div class="pg">
  <header class="pg__header">
    <div>
      <h1 class="pg__title">Promotion</h1>
      <p class="pg__subtitle">Environments and cross-connection promotion runs.</p>
    </div>
    {#if !isReadOnly}
      <button class="btn btn--primary" onclick={openWizard}>
        <svg width="13" height="13" viewBox="0 0 13 13" fill="none"><path d="M6.5 2v9M2 6.5h9" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>
        New promotion
      </button>
    {/if}
  </header>

  {#if isReadOnly}
    <div class="banner banner--warn">
      <svg width="13" height="13" viewBox="0 0 13 13" fill="none"><rect x="0.5" y="5" width="12" height="7.5" rx="1" stroke="currentColor" stroke-width="1.1"/><path d="M3 5V3.5a3.5 3.5 0 0 1 7 0V5" stroke="currentColor" stroke-width="1.1" stroke-linecap="round"/></svg>
      <p>Read-only connection — promotion is disabled.</p>
    </div>
  {/if}

  <!-- ═══════════════ Environments ═══════════════ -->
  <div class="section">
    <div class="section__head">
      <h2 class="section__title">Environments</h2>
      {#if !isReadOnly}
        <button class="btn btn--sm btn--ghost" onclick={() => { resetEnvForm(); showCreateEnv = true; }}>Add environment</button>
      {/if}
    </div>
    <p class="section-hint">
      An environment wraps a connection with promotion metadata — whether it requires approval or
      a fresh backup before a promotion run can apply.
    </p>

    {#if showCreateEnv && !isReadOnly}
      <div class="create-form">
        <div class="create-form__head">
          <h2 class="create-form__title">{editingEnv ? "Edit environment" : "New environment"}</h2>
          <button class="btn btn--ghost btn--icon" onclick={() => { showCreateEnv = false; resetEnvForm(); }} aria-label="Close">
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none"><path d="M2 2l10 10M12 2L2 12" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg>
          </button>
        </div>
        <div class="create-form__body">
          <div class="field">
            <label class="field__label" for="env-name">Name</label>
            <input id="env-name" class="field__input" bind:value={envName} placeholder="Production" maxlength="120" />
          </div>
          <div class="two-col">
            <div class="field">
              <label class="field__label" for="env-kind">Kind</label>
              <select id="env-kind" class="field__input" bind:value={envKind}>
                {#each ENV_KINDS as k (k)}<option value={k}>{k}</option>{/each}
              </select>
            </div>
            <div class="field">
              <label class="field__label" for="env-order">Promotion order</label>
              <input id="env-order" type="number" min="0" class="field__input" bind:value={envPromotionOrder} />
            </div>
          </div>
          <label class="checkbox-row">
            <input type="checkbox" bind:checked={envRequiresApproval} />
            <span>Requires approval before promotion applies</span>
          </label>
          <label class="checkbox-row">
            <input type="checkbox" bind:checked={envRequiresBackup} />
            <span>Requires a fresh backup before promotion applies</span>
          </label>
        </div>
        <div class="create-form__footer">
          <button class="btn btn--ghost" onclick={() => { showCreateEnv = false; resetEnvForm(); }}>Cancel</button>
          <button class="btn btn--primary" onclick={saveEnv} disabled={savingEnv || !envName.trim()}>
            {#if savingEnv}<span class="spin"></span>Saving…{:else}{editingEnv ? "Save changes" : "Create"}{/if}
          </button>
        </div>
      </div>
    {/if}

    {#if envLoading}
      <div class="skel-block"></div>
    {:else if environments.length === 0}
      <div class="empty empty--compact">
        <p class="empty__body">No environments configured yet. Set these up once, typically alongside connection settings.</p>
      </div>
    {:else}
      <div class="list" role="list">
        {#each environments as e (e.id)}
          <article class="card" role="listitem">
            <div class="card__body">
              <div class="card__meta-row">
                <span class="pill pill--{e.kind}">{e.kind}</span>
                {#if e.requires_approval}<span class="gen-badge">needs approval</span>{/if}
                {#if e.requires_backup}<span class="gen-badge">needs backup</span>{/if}
              </div>
              <span class="card__name">{e.name}</span>
              <span class="stat">promotion order {e.promotion_order}</span>
            </div>
            {#if !isReadOnly}
              <button class="btn btn--sm btn--ghost" onclick={() => startEditEnv(e)}>Edit</button>
            {/if}
          </article>
        {/each}
      </div>
    {/if}
  </div>
</div>

<!-- ─── Promotion wizard ─── -->
{#if wizardOpen}
  <div class="modal-backdrop" role="presentation" tabindex="-1" onclick={() => (wizardOpen = false)} onkeydown={(e) => e.key === "Escape" && (wizardOpen = false)}>
    <div class="modal modal--wide" role="dialog" aria-modal="true" tabindex="-1" onclick={(e) => e.stopPropagation()} onkeydown={(e) => e.stopPropagation()}>
      <div class="modal__head">
        <h2 class="modal__title">Promote migrations</h2>
        <div class="wizard-steps">
          {#each (["select", "drift", "review", "done"] as const) as st, i (st)}
            <span class="wizard-step {wizardStep === st ? 'wizard-step--active' : ''} {(['select','drift','review','done'] as const).indexOf(wizardStep) > i ? 'wizard-step--done' : ''}">
              {i + 1}. {st === "select" ? "Select" : st === "drift" ? "Drift-check" : st === "review" ? "Review" : "Done"}
            </span>
          {/each}
        </div>
      </div>

      <div class="modal__body">
        {#if wizardStep === "select"}
          <div class="field">
            <label class="field__label" for="wz-source">Source series <span class="field__required">required</span></label>
            <select id="wz-source" class="field__input" bind:value={wizardSourceSeriesId}>
              <option value="">Select a branch…</option>
              {#each series as s (s.id)}<option value={s.id}>{s.name} ({s.pending_count} pending, {s.applied_count} applied)</option>{/each}
            </select>
          </div>
          <div class="field">
            <label class="field__label" for="wz-target">Target connection ID <span class="field__required">required</span></label>
            <input id="wz-target" class="field__input" bind:value={wizardTargetConnectionId} placeholder="Target connection UUID…" />
            <span class="field__hint">The connection this bundle will be replayed against.</span>
          </div>
          <div class="field">
            <span class="field__label">Migrations to promote</span>
            <div class="chip-row">
              <button class="risk-chip {wizardMigrationScope === 'all' ? 'risk-chip--active' : ''}" onclick={() => (wizardMigrationScope = "all")}>All pending</button>
              <button class="risk-chip {wizardMigrationScope === 'specific' ? 'risk-chip--active' : ''}" onclick={() => (wizardMigrationScope = "specific")}>Specific IDs</button>
            </div>
            {#if wizardMigrationScope === "specific"}
              <input class="field__input" bind:value={wizardMigrationIds} placeholder="Comma-separated migration UUIDs…" />
            {/if}
          </div>
        {:else if run}
          <div class="run-summary">
            <span class="pill pill--{run.status}">{run.status}</span>
            <span class="stat mono">run {run.id.slice(0, 8)}</span>
            <span class="stat">{run.items.length} migration{run.items.length !== 1 ? "s" : ""}</span>
          </div>

          {#if wizardStep === "drift"}
            <p class="modal__text">
              Run a drift check before staging — this compares the expected base schema against
              the target's live schema and surfaces anything that changed out-of-band.
            </p>
            {#if hasEntries(run.drift_report)}
              <div class="diff-section"><span class="meta-label">Drift report</span><pre class="code-block">{pretty(run.drift_report)}</pre></div>
            {/if}
          {:else if wizardStep === "review"}
            {#if hasEntries(run.drift_report)}
              <div class="diff-section"><span class="meta-label">Drift report</span><pre class="code-block">{pretty(run.drift_report)}</pre></div>
            {/if}
            <div class="items-list">
              {#each run.items as item (item.id)}
                <div class="item-row">
                  <span class="pill pill--{item.status}">{item.status}</span>
                  <span class="stat">#{item.order_index}</span>
                  <span class="stat mono">{item.source_migration_id.slice(0, 8)}</span>
                </div>
              {/each}
            </div>
          {:else if wizardStep === "done"}
            <p class="modal__text">Promotion applied successfully.</p>
            <button class="btn btn--ghost" onclick={downloadBundle}>Download bundle</button>
          {/if}
        {/if}
      </div>

      <div class="modal__footer">
        {#if wizardStep === "select"}
          <button class="btn btn--ghost" onclick={() => (wizardOpen = false)}>Cancel</button>
          <button class="btn btn--primary" onclick={createRun} disabled={wizardBusy || !wizardSourceSeriesId || !wizardTargetConnectionId.trim()}>
            {#if wizardBusy}<span class="spin"></span>Creating…{:else}Create run{/if}
          </button>
        {:else if wizardStep === "drift"}
          <button class="btn btn--danger" onclick={cancelRun} disabled={wizardBusy}>Cancel run</button>
          <button class="btn btn--primary" onclick={runDriftCheck} disabled={wizardBusy}>
            {#if wizardBusy}<span class="spin"></span>Checking…{:else}Run drift check{/if}
          </button>
        {:else if wizardStep === "review"}
          <button class="btn btn--danger" onclick={cancelRun} disabled={wizardBusy}>Cancel run</button>
          <button class="btn btn--ghost" onclick={importRun} disabled={wizardBusy}>
            {#if wizardBusy}<span class="spin"></span>{:else}Stage bundle{/if}
          </button>
          <button class="btn btn--warning" onclick={applyRun} disabled={wizardBusy}>
            {#if wizardBusy}<span class="spin"></span>Applying…{:else}Apply promotion{/if}
          </button>
        {:else}
          <button class="btn btn--ghost" onclick={() => (wizardOpen = false)}>Close</button>
        {/if}
      </div>
    </div>
  </div>
{/if}

<style>
  .mono { font-family: var(--font-mono); }
  .pg { max-width: 1040px; margin: 0 auto; padding: 1.75rem 1.75rem 5rem; display: flex; flex-direction: column; gap: 1.5rem; }

  .pg__header { display: flex; align-items: flex-start; justify-content: space-between; gap: 1rem; }
  .pg__title { font-family: var(--font-mono); font-size: 1.375rem; font-weight: 700; color: var(--text-primary); letter-spacing: -0.025em; margin: 0 0 3px; }
  .pg__subtitle { font-size: 0.8125rem; color: var(--text-muted); margin: 0; }

  .banner { display: flex; align-items: flex-start; gap: 0.75rem; padding: 0.875rem 1.125rem; border-radius: 10px; border: 1px solid; font-size: 0.8125rem; line-height: 1.5; }
  .banner--warn { background: color-mix(in oklab, var(--warning) 7%, var(--surface)); border-color: var(--warning-border); color: var(--text-secondary); }
  .banner--warn svg { color: var(--warning); flex-shrink: 0; margin-top: 1px; }
  .banner p { margin: 0; }

  .section { display: flex; flex-direction: column; gap: 0.875rem; }
  .section__head { display: flex; align-items: center; justify-content: space-between; gap: 1rem; }
  .section__title { font-size: 1rem; font-weight: 700; color: var(--text-primary); margin: 0; font-family: var(--font-mono); }
  .section-hint { font-size: 0.8125rem; color: var(--text-muted); line-height: 1.6; margin: 0; max-width: 70ch; }

  .create-form { background: var(--surface); border: 1px solid var(--brand-border); border-radius: 14px; overflow: hidden; }
  .create-form__head { display: flex; align-items: center; justify-content: space-between; padding: 1rem 1.25rem; border-bottom: 1px solid var(--border); }
  .create-form__title { font-size: 0.9375rem; font-weight: 700; color: var(--text-primary); margin: 0; }
  .create-form__body { padding: 1.25rem; display: flex; flex-direction: column; gap: 1rem; }
  .create-form__footer { display: flex; justify-content: flex-end; gap: 0.5rem; padding: 0.875rem 1.25rem; background: var(--surface-subtle); border-top: 1px solid var(--border); }
  .two-col { display: grid; grid-template-columns: 1fr 1fr; gap: 1rem; }

  .checkbox-row { display: flex; align-items: center; gap: 8px; font-size: 0.8125rem; color: var(--text-secondary); cursor: pointer; }
  .checkbox-row input { accent-color: var(--brand); width: 15px; height: 15px; }

  .field { display: flex; flex-direction: column; gap: 5px; }
  .field__label { font-size: 0.75rem; font-weight: 600; color: var(--text-secondary); display: flex; align-items: center; gap: 5px; }
  .field__required { font-size: 0.5625rem; font-weight: 700; text-transform: uppercase; letter-spacing: .06em; padding: 1px 5px; border-radius: 3px; border: 1px solid; color: var(--brand); background: var(--brand-subtle); border-color: var(--brand-border); }
  .field__input { padding: 0.4375rem 0.75rem; font-family: var(--font-sans); font-size: 0.875rem; color: var(--text-primary); background: var(--surface-subtle); border: 1px solid var(--border); border-radius: 8px; outline: none; }
  .field__input:focus { border-color: var(--brand); background: var(--surface); }
  .field__hint { font-size: 0.75rem; color: var(--text-muted); line-height: 1.4; }

  .chip-row { display: flex; gap: 5px; flex-wrap: wrap; }
  .risk-chip { padding: 4px 12px; border-radius: 999px; font-size: 0.75rem; font-weight: 500; background: var(--surface); border: 1px solid var(--border); color: var(--text-secondary); cursor: pointer; font-family: var(--font-sans); transition: all .12s; }
  .risk-chip:hover { border-color: var(--border-strong); }
  .risk-chip--active { background: var(--brand-subtle); border-color: var(--brand-border); color: var(--brand); font-weight: 600; }

  .list { display: flex; flex-direction: column; }
  .card { display: flex; align-items: center; background: var(--surface); border: 1px solid var(--border); margin-top: -1px; padding: 0.875rem 1.125rem; gap: 0.75rem; }
  .list .card:first-child { border-radius: 12px 12px 0 0; margin-top: 0; }
  .list .card:last-child { border-radius: 0 0 12px 12px; }
  .list .card:only-child { border-radius: 12px; }
  .card:hover { z-index: 1; border-color: var(--border-strong); }
  .card__body { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 4px; }
  .card__meta-row { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
  .card__name { font-size: 0.9375rem; font-weight: 600; color: var(--text-primary); }
  .stat { font-size: 0.75rem; color: var(--text-muted); }

  .pill { display: inline-flex; align-items: center; gap: 4px; padding: 2px 8px; border-radius: 999px; font-size: 0.6875rem; font-weight: 700; border: 1px solid; text-transform: capitalize; }
  .pill--development { color: var(--text-muted); background: var(--surface-subtle); border-color: var(--border); }
  .pill--staging { color: var(--warning); background: var(--warning-subtle); border-color: var(--warning-border); }
  .pill--production { color: var(--error); background: var(--error-subtle); border-color: var(--error-border); }
  .pill--custom { color: var(--info); background: color-mix(in oklab, var(--info) 12%, var(--surface)); border-color: var(--info-border); }
  .pill--pending, .pill--created { color: var(--brand); background: var(--brand-subtle); border-color: var(--brand-border); }
  .pill--applied, .pill--completed { color: var(--success); background: var(--success-subtle); border-color: var(--success-border); }
  .pill--failed, .pill--cancelled { color: var(--error); background: var(--error-subtle); border-color: var(--error-border); }
  .pill--imported, .pill--drift_checked { color: var(--info); background: color-mix(in oklab, var(--info) 12%, var(--surface)); border-color: var(--info-border); }

  .gen-badge { font-size: 0.5625rem; font-weight: 700; text-transform: uppercase; letter-spacing: .05em; color: var(--text-muted); background: var(--surface-subtle); border: 1px solid var(--border); padding: 1px 5px; border-radius: 3px; }

  .btn { display: inline-flex; align-items: center; gap: 6px; padding: 0.4375rem 0.875rem; border-radius: 8px; font-size: 0.8125rem; font-weight: 600; cursor: pointer; font-family: var(--font-sans); border: 1px solid transparent; transition: all .15s; white-space: nowrap; }
  .btn:disabled { opacity: .45; cursor: not-allowed; }
  .btn--icon { padding: 0.4375rem; }
  .btn--sm { padding: 0.3125rem 0.625rem; font-size: 0.75rem; }
  .btn--primary { background: var(--brand); color: #fff; border-color: var(--brand); }
  .btn--primary:hover:not(:disabled) { background: var(--brand-hover); border-color: var(--brand-hover); }
  .btn--warning { background: color-mix(in oklab, var(--warning) 12%, var(--surface)); color: var(--warning); border-color: var(--warning-border); }
  .btn--warning:hover:not(:disabled) { background: color-mix(in oklab, var(--warning) 18%, var(--surface)); }
  .btn--ghost { background: transparent; color: var(--text-secondary); border-color: var(--border); }
  .btn--ghost:hover:not(:disabled) { background: var(--surface-subtle); border-color: var(--border-strong); }
  .btn--danger { background: var(--error-subtle); color: var(--error); border-color: var(--error-border); }
  .btn--danger:hover:not(:disabled) { background: color-mix(in oklab, var(--error) 15%, transparent); }

  .empty--compact { padding: 2rem; text-align: center; background: var(--surface-subtle); border: 1px dashed var(--border); border-radius: 12px; }
  .empty__body { font-size: 0.875rem; color: var(--text-muted); margin: 0; line-height: 1.6; }

  .skel-block { height: 140px; border-radius: 14px; background: linear-gradient(90deg, var(--surface-subtle) 25%, var(--border) 50%, var(--surface-subtle) 75%); background-size: 200% 100%; animation: shimmer 1.6s ease-in-out infinite; }

  .modal-backdrop { position: fixed; inset: 0; background: rgba(0,0,0,.48); z-index: var(--z-modal); display: flex; align-items: center; justify-content: center; padding: 1.5rem; backdrop-filter: blur(3px); }
  .modal { background: var(--surface); border: 1px solid var(--border); border-radius: 16px; width: 100%; max-width: 460px; overflow: hidden; box-shadow: var(--shadow-xl); }
  .modal--wide { max-width: 640px; }
  .modal__head { padding: 1.25rem 1.5rem 1rem; display: flex; flex-direction: column; gap: 0.75rem; }
  .modal__title { font-size: 1rem; font-weight: 700; color: var(--text-primary); margin: 0; font-family: var(--font-mono); }
  .modal__body { padding: 0 1.5rem 1.25rem; display: flex; flex-direction: column; gap: 0.875rem; max-height: 60vh; overflow-y: auto; }
  .modal__text { font-size: 0.875rem; color: var(--text-secondary); line-height: 1.6; margin: 0; }
  .modal__footer { display: flex; justify-content: flex-end; gap: .5rem; padding: 1rem 1.5rem; background: var(--surface-subtle); border-top: 1px solid var(--border); }

  .wizard-steps { display: flex; gap: 4px; flex-wrap: wrap; }
  .wizard-step { font-size: 0.6875rem; font-weight: 600; padding: 3px 9px; border-radius: 999px; background: var(--surface-subtle); border: 1px solid var(--border); color: var(--text-muted); }
  .wizard-step--active { color: var(--brand); background: var(--brand-subtle); border-color: var(--brand-border); }
  .wizard-step--done { color: var(--success); }

  .run-summary { display: flex; align-items: center; gap: 0.625rem; flex-wrap: wrap; padding-bottom: 0.75rem; border-bottom: 1px solid var(--border); }

  .diff-section { display: flex; flex-direction: column; gap: 4px; }
  .meta-label { font-size: 0.625rem; font-weight: 700; text-transform: uppercase; letter-spacing: 0.07em; color: var(--text-muted); }
  .code-block { font-family: var(--font-mono); font-size: 0.6875rem; line-height: 1.6; color: var(--text-secondary); background: var(--surface-subtle); border: 1px solid var(--border); border-radius: 8px; padding: 0.75rem 0.875rem; margin: 0; overflow-x: auto; max-height: 220px; overflow-y: auto; white-space: pre; }

  .items-list { display: flex; flex-direction: column; gap: 4px; max-height: 240px; overflow-y: auto; }
  .item-row { display: flex; align-items: center; gap: 8px; padding: 0.4375rem 0.625rem; background: var(--surface-subtle); border: 1px solid var(--border); border-radius: 6px; }

  .spin { width: 13px; height: 13px; border: 1.5px solid rgba(255,255,255,.3); border-top-color: #fff; border-radius: 50%; animation: rotate .6s linear infinite; flex-shrink: 0; }
  @keyframes rotate { to { transform: rotate(360deg); } }
  @keyframes shimmer { 0% { background-position: 200% 0; } 100% { background-position: -200% 0; } }

  @media (max-width: 640px) {
    .pg { padding: 1rem 1rem 3rem; }
    .two-col { grid-template-columns: 1fr; }
    .card { flex-direction: column; align-items: flex-start; }
  }
</style>
