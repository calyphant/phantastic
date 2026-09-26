<!-- src/lib/components/BackupPicker.svelte -->
<script lang="ts">
  import { createCalyphantApi } from "$lib/api";
  import { readAccessToken } from "$lib/utils/auth-cookies";
  import type { BackupsBackupRecord } from "$lib/api";

  interface Props {
    connectionId: string;
    value: string;
    disabled?: boolean;
    freshnessMinutes?: number | null;
    backupsUrl?: string | null;
  }

  let { connectionId, value = $bindable(), disabled = false, freshnessMinutes = null, backupsUrl = null }: Props = $props();

  const api = createCalyphantApi({
    getAccessToken: () => readAccessToken(),
  });

  let loading = $state(true);
  let backups = $state<BackupsBackupRecord[]>([]);

  function isStale(b: BackupsBackupRecord): boolean {
    if (!freshnessMinutes || !b.completed_at) return false;
    const ageMinutes = (Date.now() - new Date(b.completed_at).getTime()) / 60000;
    return ageMinutes > freshnessMinutes;
  }

  function fmt(iso: string | null): string {
    if (!iso) return "—";
    return new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
  }

  // Only completed AND reachable rows are pickable — an unreachable_since
  // row (lite check failed) would 404 the restore path, so never offer it.
  $effect(() => {
    if (!connectionId) return;
    loading = true;
    api.engine.backups.listBackups(connectionId, { limit: 20 }).then((r) => {
      backups = r.ok
        ? r.data.backups.filter((b) => b.status === "completed" && b.unreachable_since === null)
        : [];
      loading = false;
    });
  });
</script>

{#if loading}
  <div class="backup-picker__loading">Loading recent backups…</div>
{:else if backups.length === 0}
  <div class="backup-picker__empty">
    No completed backups yet.
    {#if backupsUrl}<a href={backupsUrl}>Create one on the backups page</a>, then retry.{/if}
  </div>
{:else}
  <select class="backup-picker__select" bind:value {disabled}>
    <option value="">No backup</option>
    {#each backups as b (b.id)}
      <option value={b.id} disabled={isStale(b)}>
        {b.label} · {fmt(b.completed_at)}{isStale(b) ? " (stale)" : ""}
      </option>
    {/each}
  </select>
{/if}

<style>
  .backup-picker__select {
    padding: 0.4375rem 0.75rem;
    font-family: var(--font-sans);
    font-size: 0.875rem;
    color: var(--text-primary);
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    border-radius: 8px;
    outline: none;
    width: 100%;
  }
  .backup-picker__select:focus { border-color: var(--brand); background: var(--surface); }
  .backup-picker__loading,
  .backup-picker__empty {
    font-size: 0.8125rem;
    color: var(--text-muted);
    line-height: 1.4;
  }
  .backup-picker__empty a { color: var(--brand); }
</style>
