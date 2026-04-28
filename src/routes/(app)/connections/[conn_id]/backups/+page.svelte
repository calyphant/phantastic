<!-- src/routes/(app)/connections/[conn_id]/backups/+page.svelte -->
<script lang="ts">
	import { onMount } from 'svelte';
	import { page } from '$app/stores';
	import {
		listBackups,
		deleteBackup,
		type Backup,
	} from '$lib/api/backups';
	import { workspace } from '$lib/stores/workspace.svelte';
	import { toasts } from '$lib/stores/toasts.svelte';
	import { formatBytes, formatRelativeTime, formatDateTime } from '$lib/utils/format';

	import BackupItem          from '$lib/components/backups/BackupItem.svelte';
	import CreateBackupForm    from '$lib/components/backups/CreateBackupForm.svelte';
	import RestoreWizard       from '$lib/components/backups/RestoreWizard.svelte';
	import ScheduleForm        from '$lib/components/backups/ScheduleForm.svelte';
	import DownloadBackupButton from '$lib/components/backups/DownloadBackupButton.svelte';
	import Badge               from '$lib/components/ui/Badge.svelte';
	import Button              from '$lib/components/ui/Button.svelte';
	import Skeleton            from '$lib/components/ui/Skeleton.svelte';
	import EmptyState          from '$lib/components/ui/EmptyState.svelte';
	import ConfirmDialog       from '$lib/components/ui/ConfirmDialog.svelte';

	const connId = $derived($page.params.conn_id as string);

	// ── State ─────────────────────────────────────────────────────────
	let backups      = $state<Backup[]>([]);
	let loading      = $state(true);
	let selectedId   = $state<string | null>(null);

	type RightPanel = 'none' | 'create' | 'restore' | 'schedule';
	let panel        = $state<RightPanel>('none');

	let deleteTarget = $state<Backup | null>(null);
	let deleting     = $state(false);

	// ── Derived ───────────────────────────────────────────────────────
	const selected = $derived(backups.find(b => b.id === selectedId) ?? null);

	const completedCount = $derived(backups.filter(b => b.status === 'completed').length);
	const totalSize      = $derived(backups.reduce((sum, b) => sum + (b.size_bytes ?? 0), 0));

	// ── Load ─────────────────────────────────────────────────────────
	async function load() {
		loading = true;
		try {
			const res = await listBackups(connId);
			backups = res.backups;
			if (!selectedId && res.backups.length) selectedId = res.backups[0].id;
		} catch {
			toasts.error('Could not load backups');
		} finally {
			loading = false;
		}
	}

	// ── Delete ────────────────────────────────────────────────────────
	async function handleDelete() {
		if (!deleteTarget) return;
		deleting = true;
		try {
			await deleteBackup(connId, deleteTarget.id);
			backups = backups.filter(b => b.id !== deleteTarget!.id);
			if (selectedId === deleteTarget.id) selectedId = backups[0]?.id ?? null;
			toasts.success('Backup deleted');
		} catch (e: unknown) {
		    toasts.error((e as Error)?.message ?? 'Delete failed');
		} finally {
			deleting = false;
			deleteTarget = null;
		}
	}

	onMount(load);

	const conn = $derived(workspace.connection);
</script>

<svelte:head>
	<title>Backups — {conn?.name ?? 'Connection'} — Calyphant</title>
</svelte:head>

<div class="backups-page">

	<!-- ── Left: backup list ── -->
	<div class="bp-list">
		<div class="bp-list-header">
			<div class="bp-list-title-row">
				<h1 class="bp-list-title">Backups</h1>
				{#if !loading && backups.length > 0}
					<span class="bp-list-meta">{completedCount} complete · {formatBytes(totalSize)}</span>
				{/if}
			</div>

			<div class="bp-list-actions">
				<Button
					variant="primary"
					size="sm"
					onclick={() => { panel = 'create'; selectedId = null; }}
				>
					<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24"
						fill="none" stroke="currentColor" stroke-width="2.5"
						stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
						<line x1="12" y1="5" x2="12" y2="19"/>
						<line x1="5" y1="12" x2="19" y2="12"/>
					</svg>
					New backup
				</Button>
				<button
					class="bp-schedule-btn"
					onclick={() => (panel = panel === 'schedule' ? 'none' : 'schedule')}
					class:active={panel === 'schedule'}
					title="Backup schedule"
					aria-pressed={panel === 'schedule'}
				>
					<svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24"
						fill="none" stroke="currentColor" stroke-width="2"
						stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
						<circle cx="12" cy="12" r="10"/>
						<polyline points="12 6 12 12 16 14"/>
					</svg>
					Schedule
				</button>
				<button class="bp-refresh-btn" onclick={load} aria-label="Refresh">
					<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24"
						fill="none" stroke="currentColor" stroke-width="2.5"
						stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
						<polyline points="23 4 23 10 17 10"/>
						<path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/>
					</svg>
				</button>
			</div>
		</div>

		<!-- Backup list body -->
		<div class="bp-list-body">
			{#if loading}
				{#each Array(4) as _, i (i)}
					<div class="bp-skeleton">
						<div class="bp-sk-row">
							<Skeleton width="28px" height="28px" radius="6px" />
							<div class="bp-sk-col">
								<Skeleton width="65%" height="13px" />
								<Skeleton width="45%" height="11px" />
							</div>
							<Skeleton width="60px" height="18px" radius="999px" />
						</div>
					</div>
				{/each}

			{:else if backups.length === 0}
				<EmptyState
					title="No backups yet"
					description="Create your first backup to protect your data."
				>
					{#snippet icon()}
						<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40" viewBox="0 0 24 24"
							fill="none" stroke="currentColor" stroke-width="1.5"
							stroke-linecap="round" stroke-linejoin="round">
							<path d="M20 16V7a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v9m16 0-3.33-3.33a2 2 0 0 0-2.83 0L12 15"/>
							<path d="m2 16 3.33-3.33a2 2 0 0 1 2.83 0L10 14"/>
						</svg>
					{/snippet}
					{#snippet action()}
						<Button variant="primary" onclick={() => (panel = 'create')}>Create backup</Button>
					{/snippet}
				</EmptyState>

			{:else}
				{#each backups as backup (backup.id)}
					<BackupItem
						{backup}
						selected={selectedId === backup.id && panel !== 'create' && panel !== 'schedule'}
						onselect={() => { selectedId = backup.id; panel = 'none'; }}
						onrestore={() => { selectedId = backup.id; panel = 'restore'; }}
						ondownload={() => { selectedId = backup.id; }}
						ondelete={() => (deleteTarget = backup)}
					/>
				{/each}
			{/if}
		</div>
	</div>

	<!-- ── Right: detail / panels ── -->
	<div class="bp-detail">
		{#if panel === 'create'}
			<div class="bp-panel-wrap">
				<div class="bp-panel-header">
					<h2 class="bp-panel-title">New backup</h2>
					<button class="bp-panel-close" onclick={() => (panel = 'none')} aria-label="Close">
						<svg xmlns="http://www.w3.org/2000/svg" width="15" height="15" viewBox="0 0 24 24"
							fill="none" stroke="currentColor" stroke-width="2.5"
							stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
							<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
						</svg>
					</button>
				</div>
				<CreateBackupForm
					connectionId={connId}
					onCreated={(b) => { backups = [b, ...backups]; selectedId = b.id; panel = 'none'; }}
					onCancel={() => (panel = 'none')}
				/>
			</div>

		{:else if panel === 'schedule'}
			<div class="bp-panel-wrap">
				<div class="bp-panel-header">
					<h2 class="bp-panel-title">Backup schedule</h2>
					<button class="bp-panel-close" onclick={() => (panel = 'none')} aria-label="Close">
						<svg xmlns="http://www.w3.org/2000/svg" width="15" height="15" viewBox="0 0 24 24"
							fill="none" stroke="currentColor" stroke-width="2.5"
							stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
							<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
						</svg>
					</button>
				</div>
				<div class="bp-panel-body">
					<ScheduleForm connectionId={connId} />
				</div>
			</div>

		{:else if panel === 'restore' && selected}
			<RestoreWizard
				backup={selected}
				connectionId={connId}
				onRestored={() => { panel = 'none'; load(); }}
				onCancel={() => (panel = 'none')}
			/>

		{:else if selected}
			<!-- Backup detail view -->
			<div class="bp-detail-view">
				<div class="bp-detail-header">
					<div class="bp-detail-title-row">
						<h2 class="bp-detail-name">{selected.label}</h2>
						<Badge variant={
							selected.status === 'completed' ? 'success' :
							selected.status === 'failed' ? 'error' :
							selected.status === 'running' ? 'brand' :
							selected.status === 'restored' ? 'warning' : 'neutral'
						}>{selected.status}</Badge>
					</div>

					<div class="bp-detail-meta">
						<span title={formatDateTime(selected.created_at)}>
							{formatRelativeTime(selected.created_at)}
						</span>
						<span>·</span>
						<span>{selected.format.toUpperCase()}</span>
						{#if selected.size_bytes}
							<span>·</span>
							<span>{formatBytes(selected.size_bytes)}</span>
						{/if}
						{#if selected.total_rows}
							<span>·</span>
							<span>{selected.total_rows.toLocaleString()} rows</span>
						{/if}
						{#if selected.part_count > 1}
							<span>·</span>
							<span>{selected.part_count} parts</span>
						{/if}
					</div>

					{#if selected.error}
						<div class="bp-detail-error">
							<code>{selected.error}</code>
						</div>
					{/if}
				</div>

				<!-- Actions -->
				{#if selected.status === 'completed'}
					<div class="bp-detail-actions">
						<DownloadBackupButton
							connectionId={connId}
							backupId={selected.id}
							partCount={selected.part_count}
						/>
						<Button
							variant="secondary"
							onclick={() => (panel = 'restore')}
						>
							<svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24"
								fill="none" stroke="currentColor" stroke-width="2"
								stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
								<polyline points="1 4 1 10 7 10"/>
								<path d="M3.51 15a9 9 0 1 0 .49-3.84"/>
							</svg>
							Restore
						</Button>
						<Button
							variant="danger-ghost"
							onclick={() => (deleteTarget = selected)}
						>
							Delete
						</Button>
					</div>
				{/if}

				<!-- Metadata grid -->
				<div class="bp-detail-grid">
					{#each ([
						['ID',             selected.id],
						['Format',         selected.format.toUpperCase()],
						['Status',         selected.status],
						['Created',        formatDateTime(selected.created_at)],
						['Completed',      selected.completed_at ? formatDateTime(selected.completed_at) : '—'],
						['Size',           selected.size_bytes ? formatBytes(selected.size_bytes) : '—'],
						['Rows',           selected.total_rows ? selected.total_rows.toLocaleString() : '—'],
						['Parts',          String(selected.part_count)],
						['Schema version', selected.schema_version ?? '—'],
					] as [string, string][]) as [label, value] (label)}
						<div class="bp-meta-item">
							<span class="bp-meta-label">{label}</span>
							<span class="bp-meta-value">{value}</span>
						</div>
					{/each}
				</div>
			</div>

		{:else if !loading}
			<EmptyState
				title="Select a backup"
				description="Choose a backup from the list to view details, download, or restore."
			>
				{#snippet icon()}
					<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40" viewBox="0 0 24 24"
						fill="none" stroke="currentColor" stroke-width="1.5"
						stroke-linecap="round" stroke-linejoin="round">
						<path d="M20 16V7a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v9m16 0-3.33-3.33a2 2 0 0 0-2.83 0L12 15"/>
						<path d="m2 16 3.33-3.33a2 2 0 0 1 2.83 0L10 14"/>
					</svg>
				{/snippet}
			</EmptyState>
		{/if}
	</div>
</div>

<!-- Delete confirm -->
<ConfirmDialog
	open={deleteTarget !== null}
	title="Delete backup?"
	description="This will permanently remove the backup and all its parts from storage. This cannot be undone."
	confirmLabel="Delete backup"
	loading={deleting}
	onconfirm={handleDelete}
	oncancel={() => (deleteTarget = null)}
/>

<style>
	.backups-page {
		display: grid;
		grid-template-columns: 340px 1fr;
		height: 100%;
		overflow: hidden;
		background: var(--bg);
	}

	/* ── Left list ── */
	.bp-list {
		display: flex;
		flex-direction: column;
		height: 100%;
		background: var(--surface);
		border-right: 1px solid var(--border);
		overflow: hidden;
	}

	.bp-list-header {
		padding: 14px 14px 10px;
		border-bottom: 1px solid var(--border);
		display: flex;
		flex-direction: column;
		gap: 10px;
		flex-shrink: 0;
	}

	.bp-list-title-row {
		display: flex;
		align-items: baseline;
		gap: 8px;
	}

	.bp-list-title {
		font-size: 1rem;
		font-weight: 700;
		letter-spacing: -0.02em;
		margin: 0;
	}

	.bp-list-meta {
		font-size: 0.6875rem;
		color: var(--text-muted);
		font-family: var(--font-mono);
	}

	.bp-list-actions {
		display: flex;
		align-items: center;
		gap: 6px;
	}

	.bp-schedule-btn, .bp-refresh-btn {
		display: inline-flex;
		align-items: center;
		gap: 5px;
		padding: 5px 10px;
		background: none;
		border: 1px solid var(--border);
		border-radius: var(--radius-md);
		cursor: pointer;
		font-size: 0.75rem;
		font-weight: 500;
		color: var(--text-secondary);
		transition: background 80ms, color 80ms, border-color 80ms;
	}
	.bp-schedule-btn:hover, .bp-refresh-btn:hover { background: var(--surface-subtle); color: var(--text-primary); }
	.bp-schedule-btn.active { background: var(--brand-subtle); color: var(--brand); border-color: color-mix(in srgb, var(--brand) 30%, transparent); }

	.bp-refresh-btn { padding: 5px 7px; }

	.bp-list-body {
		flex: 1;
		overflow-y: auto;
	}

	.bp-skeleton {
		padding: 10px 14px;
		border-bottom: 1px solid var(--border);
	}

	.bp-sk-row { display: flex; align-items: center; gap: 10px; }
	.bp-sk-col { flex: 1; display: flex; flex-direction: column; gap: 5px; }

	/* ── Right detail ── */
	.bp-detail {
		display: flex;
		flex-direction: column;
		height: 100%;
		overflow: hidden;
	}

	/* Panel wrapper (create/schedule) */
	.bp-panel-wrap {
		display: flex;
		flex-direction: column;
		height: 100%;
		overflow: hidden;
		background: var(--surface);
	}

	.bp-panel-header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: 14px 20px;
		border-bottom: 1px solid var(--border);
		flex-shrink: 0;
	}

	.bp-panel-title {
		font-size: 1rem;
		font-weight: 700;
		letter-spacing: -0.02em;
		margin: 0;
	}

	.bp-panel-close {
		background: none;
		border: none;
		padding: 4px;
		cursor: pointer;
		color: var(--text-muted);
		border-radius: var(--radius-md);
		display: flex;
		transition: color 100ms, background 100ms;
	}
	.bp-panel-close:hover { color: var(--text-primary); background: var(--surface-subtle); }

	.bp-panel-body {
		flex: 1;
		overflow-y: auto;
		padding: 16px;
	}

	/* Backup detail */
	.bp-detail-view {
		display: flex;
		flex-direction: column;
		height: 100%;
		overflow-y: auto;
		background: var(--surface);
	}

	.bp-detail-header {
		padding: 20px 24px;
		border-bottom: 1px solid var(--border);
		display: flex;
		flex-direction: column;
		gap: 8px;
		flex-shrink: 0;
	}

	.bp-detail-title-row {
		display: flex;
		align-items: center;
		gap: 10px;
	}

	.bp-detail-name {
		font-size: 1.125rem;
		font-weight: 700;
		letter-spacing: -0.02em;
		margin: 0;
		font-family: var(--font-mono);
	}

	.bp-detail-meta {
		display: flex;
		align-items: center;
		gap: 6px;
		font-size: 0.75rem;
		color: var(--text-muted);
		flex-wrap: wrap;
	}

	.bp-detail-error {
		padding: 8px 12px;
		background: var(--error-subtle);
		border: 1px solid color-mix(in srgb, var(--error) 25%, transparent);
		border-radius: var(--radius-md);
	}

	.bp-detail-error code {
		font-family: var(--font-mono);
		font-size: 0.75rem;
		color: var(--error);
		background: none;
		border: none;
		padding: 0;
		word-break: break-all;
	}

	.bp-detail-actions {
		display: flex;
		align-items: center;
		gap: 8px;
		padding: 14px 24px;
		border-bottom: 1px solid var(--border);
		flex-shrink: 0;
	}

	/* Metadata grid */
	.bp-detail-grid {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 1px;
		background: var(--border);
		border-top: 1px solid var(--border);
	}

	.bp-meta-item {
		display: flex;
		flex-direction: column;
		gap: 3px;
		padding: 12px 24px;
		background: var(--surface);
	}

	.bp-meta-label {
		font-size: 0.6875rem;
		font-weight: 600;
		letter-spacing: 0.05em;
		text-transform: uppercase;
		color: var(--text-muted);
	}

	.bp-meta-value {
		font-size: 0.8125rem;
		color: var(--text-primary);
		font-family: var(--font-mono);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	/* Responsive */
	@media (max-width: 768px) {
		.backups-page { grid-template-columns: 1fr; }
		.bp-detail { display: none; }
	}
</style>
