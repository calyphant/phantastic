<script lang="ts">
  import { onDestroy } from "svelte";
  import { createCalyphantApi, type BackupsApi } from "$lib/api";
  import { readAccessToken } from "$lib/utils/auth-cookies";
  import { toast } from "$lib/stores/toast.svelte";
  import { workspaceScopedStatusMessage } from "$lib/utils/workspace-api-errors";
  import type { BackupsHealthResponse } from "$lib/api/types";
  import { toHealthBadge } from "$lib/viewmodels/backups";

  interface Props {
    api?: BackupsApi;
    connectionId: string;
    backupId: string;
  }

  let { api, connectionId, backupId }: Props = $props();

  const client: BackupsApi = $derived(
    api ?? createCalyphantApi({ getAccessToken: () => readAccessToken() }).engine.backups
  );

  let health = $state<BackupsHealthResponse | null>(null);
  let loading = $state(true);
  let fetchError = $state("");
  let drilling = $state(false);
  let drillNote = $state("");
  let drillTimer: ReturnType<typeof setInterval> | null = null;
  let drillBaseline = 0;
  let controller: AbortController | null = null;

  const badge = $derived(health ? toHealthBadge(health) : null);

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

  async function load(signal?: AbortSignal) {
    try {
      const res = await client.getBackupHealth(connectionId, backupId, undefined, signal);
      if (res.ok) {
        health = res.data;
        fetchError = "";
      } else if (res.meta.status === 404) {
        fetchError = "Backup not found.";
      } else {
        const scoped = workspaceScopedStatusMessage(res.meta.status);
        fetchError = scoped?.message ?? res.error.error ?? "Couldn't load health history.";
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      fetchError = "Network error.";
    } finally {
      loading = false;
    }
  }

  async function runDrill() {
    if (drilling || !health?.drill_supported) return;
    drilling = true;
    drillNote = "";
    controller?.abort();
    controller = new AbortController();
    try {
      const res = await client.triggerRestoreDrill(
        connectionId,
        backupId,
        undefined,
        controller.signal
      );
      if (!res.ok) {
        // 429 message covers daily cap, concurrent lock, and tier interval —
        // surface it verbatim per the contract.
        const scoped = workspaceScopedStatusMessage(res.meta.status);
        drillNote = scoped?.message ?? res.error.error ?? "Couldn't start the drill.";
        if (scoped) toast.error(scoped.title, scoped.message);
        else if (res.meta.status === 422) toast.error("Drill not supported for this format");
        else toast.error("Drill failed", res.error.error);
        return;
      }
      drillBaseline = health?.checks.length ?? 0;
      toast.success("Drill queued", "Watching for the result — usually 30s to 5min.");
      startDrillWatch();
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      drillNote = "Network error.";
    } finally {
      drilling = false;
      controller = null;
    }
  }

  function startDrillWatch() {
    stopDrillWatch();
    let attempts = 0;
    drillTimer = setInterval(async () => {
      attempts += 1;
      await load();
      const arrived =
        (health?.checks.length ?? 0) > drillBaseline &&
        (health?.checks ?? []).some((c) => c.kind === "full_drill");
      if (arrived || attempts >= 60 || !health) {
        stopDrillWatch();
        if (arrived) {
          const latest = health?.checks.find((c) => c.kind === "full_drill");
          if (latest?.outcome === "restore_succeeded") {
            toast.success("Drill complete", "This backup restores cleanly.");
          } else {
            toast.warning("Drill failed", "See the health history for the failure detail.");
          }
        }
      }
    }, 8000);
  }

  function stopDrillWatch() {
    if (drillTimer) {
      clearInterval(drillTimer);
      drillTimer = null;
    }
  }

  $effect(() => {
    loading = true;
    fetchError = "";
    controller?.abort();
    controller = new AbortController();
    const signal = controller.signal;
    void load(signal);
    return () => controller?.abort();
  });

  onDestroy(() => {
    stopDrillWatch();
    controller?.abort();
  });
</script>

<div class="health-strip">
  <div class="health-strip__head">
    <span class="health-strip__title">Backup health</span>
    {#if badge}
      <span class="health-badge health-badge--{badge.kind}" title={badge.caveat ?? undefined}>
        {badge.label}
      </span>
    {/if}
  </div>

  {#if loading}
    <p class="health-strip__muted">Checking health history…</p>
  {:else if fetchError}
    <p class="health-strip__error">{fetchError}</p>
  {:else if health}
    {#if badge?.caveat}
      <p class="health-strip__caveat">{badge.caveat}</p>
    {/if}
    {#if health.checks.length === 0}
      <p class="health-strip__muted">No health checks recorded yet.</p>
    {:else}
      <ul class="health-list">
        {#each health.checks.slice(0, 5) as check (check.created_at + check.kind)}
          <li class="health-list__row">
            <span class="health-list__kind"
              >{check.kind === "lite" ? "Lite check" : "Full drill"}</span
            >
            <span class="health-list__outcome">{check.outcome.replaceAll("_", " ")}</span>
            <span class="health-list__date">{fmtDate(check.created_at)}</span>
          </li>
        {/each}
      </ul>
    {/if}
    {#if drillNote}
      <p class="health-strip__error" role="alert">{drillNote}</p>
    {/if}
    <div class="health-strip__actions">
      {#if health.drill_supported}
        <button class="btn-outline" onclick={runDrill} disabled={drilling}>
          {#if drilling}
            <span class="spin-xs" aria-hidden="true"></span>
            Queued…
          {:else}
            Run full restore drill
          {/if}
        </button>
      {:else if health.drill_reason}
        <p class="health-strip__muted">{health.drill_reason}</p>
      {/if}
    </div>
  {/if}
</div>

<style>
  .health-strip {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    padding: 0.875rem 1rem;
    display: flex;
    flex-direction: column;
    gap: 0.625rem;
  }
  .health-strip__head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
  }
  .health-strip__title {
    font-size: 0.6875rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.07em;
    color: var(--text-muted);
  }
  .health-badge {
    font-size: 0.6875rem;
    font-weight: 700;
    padding: 2px 9px;
    border-radius: 999px;
    border: 1px solid;
    white-space: nowrap;
  }
  .health-badge--restores_cleanly {
    background: var(--success-subtle);
    border-color: var(--success-border);
    color: var(--success);
  }
  .health-badge--present_verified {
    background: var(--info-subtle);
    border-color: var(--info-border);
    color: var(--info);
  }
  .health-badge--unreachable {
    background: var(--error-subtle);
    border-color: var(--error-border);
    color: var(--error);
  }
  .health-badge--none,
  .health-badge--unknown {
    background: var(--surface-subtle);
    border-color: var(--border);
    color: var(--text-muted);
  }
  .health-strip__caveat {
    font-size: 0.75rem;
    color: var(--text-muted);
    margin: 0;
    line-height: 1.5;
  }
  .health-strip__muted {
    font-size: 0.8125rem;
    color: var(--text-muted);
    margin: 0;
  }
  .health-strip__error {
    font-size: 0.8125rem;
    color: var(--error);
    margin: 0;
  }
  .health-list {
    list-style: none;
    padding: 0;
    margin: 0;
    display: flex;
    flex-direction: column;
  }
  .health-list__row {
    display: flex;
    align-items: baseline;
    gap: 0.625rem;
    padding: 0.375rem 0;
    border-top: 1px solid var(--border);
    font-size: 0.75rem;
  }
  .health-list__kind {
    font-weight: 600;
    color: var(--text-secondary);
    flex-shrink: 0;
  }
  .health-list__outcome {
    color: var(--text-secondary);
    font-family: var(--font-mono);
  }
  .health-list__date {
    margin-left: auto;
    color: var(--text-muted);
    white-space: nowrap;
  }
  .health-strip__actions {
    display: flex;
    align-items: center;
    gap: 0.5rem;
  }
  .health-strip__actions .health-strip__muted {
    font-size: 0.75rem;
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
    white-space: nowrap;
  }
  .btn-outline:hover:not(:disabled) {
    border-color: var(--border-strong);
    color: var(--text-primary);
  }
  .btn-outline:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
  .spin-xs {
    display: inline-block;
    width: 12px;
    height: 12px;
    border: 1.5px solid var(--border-strong);
    border-top-color: var(--brand);
    border-radius: 50%;
    animation: bk-spin 0.6s linear infinite;
  }
  @keyframes bk-spin {
    to {
      transform: rotate(360deg);
    }
  }
</style>
