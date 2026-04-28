<script lang="ts">
  import type { PageProps } from './$types';
  import { page } from '$app/stores';
  import Button from '$lib/components/Button.svelte';
  import Spinner from '$lib/components/Spinner.svelte';
  import EmptyState from '$lib/components/EmptyState.svelte';
  import ConfirmModal from '$lib/components/ConfirmModal.svelte';
  import { authState } from '$lib/states/auth.svelte';
  import { workspaceState } from '$lib/states/workspace.svelte';
  import { pushToast } from '$lib/states/notifications.svelte';
  import { toUserMessage } from '$lib/api/errors';
  import * as migrationsApi from '$lib/api/migrations';
  import type { Migration } from '$lib/api/types';

  let { data }: PageProps = $props();
  const migrationId = $derived(($page.params as Record<string, string>).migrationId);
  const connectionId = $derived(workspaceState.currentConnectionId);

  let migration = $state<Migration | null>(null);
  let loading = $state(true);
  let applying = $state(false);
  let showApply = $state(false);

  async function loadMigration() {
    if (!connectionId || !authState.accessToken) return;
    loading = true;
    const r = await migrationsApi.getMigration(connectionId, migrationId, { token: authState.accessToken });
    loading = false;
    if (r.ok) migration = r.data;
    else pushToast({ level: 'error', title: toUserMessage(r.error) });
  }

  $effect(() => {
    if (!connectionId) {
      migration = null;
      loading = false;
      return;
    }
    loading = true;
    void loadMigration();
  });

  async function applyMigration() {
    if (!migration || !connectionId || !authState.accessToken) return;
    applying = true;
    const r = await migrationsApi.applyMigration(connectionId, migrationId, { token: authState.accessToken });
    applying = false;
    if (r.ok) {
      migration = { ...migration, applied: true };
      pushToast({ level: 'success', title: 'Migration applied' });
    } else pushToast({ level: 'error', title: toUserMessage(r.error) });
    showApply = false;
  }
</script>

<svelte:head><title>{migration?.label ?? 'Migration'} — {data.workspace.name}</title></svelte:head>

<div style="max-width:800px;">
  {#if !connectionId}
    <EmptyState title="No connection selected" description="Choose a connection from the sidebar to view migration details." />
  {:else if loading}
    <div style="display:flex;justify-content:center;padding:48px;"><Spinner size="md" /></div>
  {:else if migration}
    <div style="display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:20px;">
      <div>
        <h1 style="font-size:1.375rem;font-weight:700;color:var(--text-primary);margin:0 0 4px;">{migration.label ?? `Migration #${migration.order_index}`}</h1>
        <p style="font-size:0.8125rem;color:var(--text-secondary);margin:0;">v{migration.version} · {new Date(migration.created_at).toLocaleDateString()}</p>
      </div>
      {#if !migration.applied && migration.syntax_valid && !migration.has_conflict}
        <Button variant="primary" size="sm" onclick={() => showApply = true}>Apply</Button>
      {/if}
    </div>

    {#if !migration.syntax_valid}
      <div style="padding:12px 16px;background:rgba(239,68,68,0.1);border:1px solid rgba(239,68,68,0.2);border-radius:8px;font-size:0.8125rem;color:#ef4444;margin-bottom:16px;">This migration has invalid SQL syntax and cannot be applied.</div>
    {/if}
    {#if migration.has_conflict}
      <div style="padding:12px 16px;background:rgba(234,179,8,0.1);border:1px solid rgba(234,179,8,0.2);border-radius:8px;font-size:0.8125rem;color:#eab308;margin-bottom:16px;">This migration has a conflict that must be resolved before applying.</div>
    {/if}

    <div style="background:var(--surface);border:1px solid var(--border);border-radius:12px;overflow:hidden;">
      <div style="padding:8px 16px;font-size:0.6875rem;font-weight:600;color:var(--text-muted);text-transform:uppercase;letter-spacing:0.05em;border-bottom:1px solid var(--border);">SQL</div>
      <pre style="padding:16px;margin:0;font-size:0.75rem;font-family:var(--font-mono);color:var(--text-primary);overflow-x:auto;line-height:1.6;">{migration.up_sql}</pre>
    </div>
  {/if}
</div>

<ConfirmModal open={showApply} title="Apply migration?" description="This will execute the migration SQL against the database." sql={migration ? [migration.up_sql] : []} confirmLabel="Apply" variant="primary" loading={applying} onconfirm={applyMigration} oncancel={() => showApply = false} />
