<script lang="ts">
	import { onMount } from 'svelte';
	import { page } from '$app/stores';
	import {
		diffAgainstConnection,
		diffAgainstSql,
		diffAgainstCalyph,
		historyDiff,
		type DiffResponse,
	} from '$lib/api/schema-intelligence';
	import { listConnections } from '$lib/api/connections';
	import { listMigrations } from '$lib/api/migrations';
	import { createMigration } from '$lib/api/migrations';
	import { workspace } from '$lib/stores/workspace.svelte';
	import { toasts } from '$lib/stores/toasts.svelte';
	import type { Connection } from '$lib/api/connections';
	import type { Migration } from '$lib/api/migrations';

	import DiffViewer        from '$lib/components/diff/DiffViewer.svelte';
	import DiffSourceSelector from '$lib/components/diff/DiffSourceSelector.svelte';
	import type { DiffSource } from '$lib/components/diff/DiffSourceSelector.svelte';
	import Skeleton  from '$lib/components/ui/Skeleton.svelte';
	import EmptyState from '$lib/components/ui/EmptyState.svelte';
	// Retained import
	import Badge      from '$lib/components/ui/Badge.svelte';

	// Fix 1: Cast to string to fix TS "string | undefined" assignment errors
	const connId = $derived($page.params.conn_id as string);

	type PageTab = 'live' | 'history';
	let activeTab = $state<PageTab>('live');

	// ── Live diff ─────────────────────────────────────────────────────
	let connections  = $state<Connection[]>([]);
	let diffResult   = $state<DiffResponse | null>(null);
	let diffLoading  = $state(false);
	let applying     = $state(false);

	// ── History diff ──────────────────────────────────────────────────
	let migrations       = $state<Migration[]>([]);
	let migrationsLoading = $state(false);
	let fromVersion      = $state('');
	let toVersion        = $state('');
	let historyResult    = $state<DiffResponse | null>(null);
	let historyLoading   = $state(false);

	async function handleSourceSelected(source: DiffSource) {
		diffLoading = true;
		diffResult  = null;
		try {
			if (source.type === 'connection') {
				diffResult = await diffAgainstConnection(connId, { target_connection_id: source.connectionId });
			} else if (source.type === 'sql') {
				diffResult = await diffAgainstSql(connId, { schema_sql: source.sql });
			} else if (source.type === 'calyph') {
				diffResult = await diffAgainstCalyph(connId, { backup_file: source.file });
			}
		// Fix 2: Remove ': any' and cast e inside catch
		} catch (e) {
			toasts.error((e as Error)?.message ?? 'Diff failed');
		} finally {
			diffLoading = false;
		}
	}

	async function handleHistoryDiff() {
		if (!fromVersion && !toVersion) return;
		historyLoading = true;
		historyResult  = null;
		try {
			const res = await historyDiff(connId, {
				from_version: fromVersion || undefined,
				to_version:   toVersion   || undefined,
				semantic: true,
			});
			// historyDiff returns HistoryDiffResponse, map to DiffResponse shape
			historyResult = {
				source_label:          fromVersion || 'baseline',
				target_label:          toVersion   || 'latest',
				// FIX: Cast specifically to the type DiffResponse expects for 'changes'
				changes:               (res.changes as DiffResponse['changes']) ?? [],
				sql:                   res.up_sql ?? '',
				has_destructive_changes: res.has_destructive_changes ?? false,
				summary:               res.summary ?? '',
				diff_source:           'live',
				error:                 null,
			};
		} catch (e) {
			toasts.error((e as Error)?.message ?? 'History diff failed');
		} finally {
			historyLoading = false;
		}
	}

	async function handleCreateMigration() {
		if (!diffResult || diffResult.changes.length === 0) return;
		applying = true;
		try {
			const m = await createMigration(connId, {
				label:        `sync_${new Date().toISOString().slice(0, 10)}`,
				up_sql:       diffResult.sql,
				generated_by: 'diff',
			});
			toasts.success('Migration created', {
				action: {
					label: 'View',
					onClick: () => (window.location.href = `/connections/${connId}/migrations/${m.id}`),
				},
			});
		// Fix 2: Remove ': any' and cast e inside catch
		} catch (e) {
			toasts.error((e as Error)?.message ?? 'Failed to create migration');
		} finally {
			applying = false;
		}
	}

	onMount(async () => {
		// Load all connections for the source selector
		try {
			const res = await listConnections({ limit: 100 });
			connections = res.items;
		} catch { /* silent */ }

		// Load migrations for history diff
		migrationsLoading = true;
		try {
			migrations = await listMigrations(connId, { limit: 200 });
		} catch { /* silent */ }
		finally { migrationsLoading = false; }
	});

	const conn = $derived(workspace.connection);
</script>

<svelte:head>
	<title>Schema Diff — {conn?.name ?? 'Connection'} — Calyphant</title>
</svelte:head>

<div class="diff-page">
	<header class="dp-header">
		<div class="dp-header-left">
			<h1 class="dp-title">Schema Diff</h1>
			{#if conn}
				<span class="dp-conn-name">{conn.name}</span>
				{#if conn.pg_version}
					<Badge variant="neutral">
						PG {conn.pg_version.split(' ')[0]}
					</Badge>
				{/if}
			{/if}
		</div>

		<div class="dp-tabs" role="tablist">
			<button
				class="dp-tab"
				class:active={activeTab === 'live'}
				role="tab"
				aria-selected={activeTab === 'live'}
				onclick={() => { activeTab = 'live'; diffResult = null; }}
			>
				<svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24"
					fill="none" stroke="currentColor" stroke-width="2"
					stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
					<line x1="18" y1="20" x2="18" y2="10"/>
					<line x1="12" y1="20" x2="12" y2="4"/>
					<line x1="6" y1="20" x2="6" y2="14"/>
				</svg>
				Live diff
			</button>
			<button
				class="dp-tab"
				class:active={activeTab === 'history'}
				role="tab"
				aria-selected={activeTab === 'history'}
				onclick={() => { activeTab = 'history'; historyResult = null; }}
			>
				<svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24"
					fill="none" stroke="currentColor" stroke-width="2"
					stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
					<circle cx="12" cy="12" r="10"/>
					<polyline points="12 6 12 12 16 14"/>
				</svg>
				Migration history
			</button>
		</div>
	</header>

	{#if activeTab === 'live'}
		<div class="dp-body">
			<div class="dp-selector">
				<DiffSourceSelector
					{connections}
					currentConnectionId={connId}
					onselect={handleSourceSelected}
				/>

				{#if conn}
					<div class="dp-current-schema">
						<div class="dp-cs-header">
							<span class="dp-cs-label">Source (live)</span>
						</div>
						<div class="dp-cs-body">
							<span class="dp-cs-name">{conn.name}</span>
							<span class="dp-cs-meta">{conn.host}/{conn.database}</span>
							<span class="dp-cs-pg">PG {conn.pg_version?.split(' ')[0] ?? '—'}</span>
						</div>
					</div>
				{/if}
			</div>

			<div class="dp-result">
				{#if diffLoading}
					<div class="dp-loading">
						<div class="dp-loading-inner">
							<svg class="animate-spin dp-loading-icon" xmlns="http://www.w3.org/2000/svg"
								width="28" height="28" viewBox="0 0 24 24"
								fill="none" stroke="currentColor" stroke-width="2"
								stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
								<path d="M21 12a9 9 0 1 1-6.219-8.56"/>
							</svg>
							<p class="dp-loading-text">Comparing schemas…</p>
						</div>
					</div>

				{:else if diffResult}
					<DiffViewer
						diff={diffResult}
						onApply={handleCreateMigration}
						{applying}
					/>

				{:else}
					<EmptyState
						title="Select a source to compare"
						description="Choose another connection, paste SQL, or upload a .calyph backup to see schema differences."
					>
						{#snippet icon()}
							<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40" viewBox="0 0 24 24"
								fill="none" stroke="currentColor" stroke-width="1.5"
								stroke-linecap="round" stroke-linejoin="round">
								<line x1="18" y1="20" x2="18" y2="10"/>
								<line x1="12" y1="20" x2="12" y2="4"/>
								<line x1="6" y1="20" x2="6" y2="14"/>
							</svg>
						{/snippet}
					</EmptyState>
				{/if}
			</div>
		</div>

	{:else}
		<div class="dp-history">
			<div class="dp-history-controls">
				<h2 class="dp-history-title">Compare migration history</h2>
				<p class="dp-history-hint">
					Diff the schema between any two points in your migration history.
					Leave "From" empty to compare against the baseline (before all migrations).
				</p>

				<div class="dp-history-selects">
					<div class="dp-history-field">
						<label class="label" for="hist-from">From version</label>
						{#if migrationsLoading}
							<Skeleton height="38px" />
						{:else}
							<select id="hist-from" class="input" bind:value={fromVersion}>
								<option value="">Baseline (empty DB)</option>
								{#each migrations as m (m.version)}
									<option value={m.version}>{m.version} — {m.label}</option>
								{/each}
							</select>
						{/if}
					</div>

					<span class="dp-history-arrow" aria-hidden="true">→</span>

					<div class="dp-history-field">
						<label class="label" for="hist-to">To version</label>
						{#if migrationsLoading}
							<Skeleton height="38px" />
						{:else}
							<select id="hist-to" class="input" bind:value={toVersion}>
								<option value="">Latest (current)</option>
								{#each migrations as m (m.version)}
									<option value={m.version}>{m.version} — {m.label}</option>
								{/each}
							</select>
						{/if}
					</div>

					<button
						class="dp-history-run-btn"
						onclick={handleHistoryDiff}
						disabled={historyLoading || migrationsLoading}
					>
						{#if historyLoading}
							<svg class="animate-spin" xmlns="http://www.w3.org/2000/svg" width="13" height="13"
								viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3"
								stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
								<path d="M21 12a9 9 0 1 1-6.219-8.56"/>
							</svg>
							Computing…
						{:else}
							Compare
						{/if}
					</button>
				</div>
			</div>

			<div class="dp-history-result">
				{#if historyLoading}
					<div class="dp-loading">
						<svg class="animate-spin dp-loading-icon" xmlns="http://www.w3.org/2000/svg"
							width="28" height="28" viewBox="0 0 24 24"
							fill="none" stroke="currentColor" stroke-width="2"
							stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
							<path d="M21 12a9 9 0 1 1-6.219-8.56"/>
						</svg>
					</div>

				{:else if historyResult}
					<DiffViewer diff={historyResult} />

				{:else}
					<EmptyState
						title="Select a range"
						description="Choose two migration versions above and click Compare."
					>
						{#snippet icon()}
							<svg xmlns="http://www.w3.org/2000/svg" width="36" height="36" viewBox="0 0 24 24"
								fill="none" stroke="currentColor" stroke-width="1.5"
								stroke-linecap="round" stroke-linejoin="round">
								<circle cx="12" cy="12" r="10"/>
								<polyline points="12 6 12 12 16 14"/>
							</svg>
						{/snippet}
					</EmptyState>
				{/if}
			</div>
		</div>
	{/if}
</div>

<style>
	.diff-page {
		display: flex;
		flex-direction: column;
		height: 100%;
		overflow: hidden;
		background: var(--bg);
	}

	/* Header */
	.dp-header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: 14px 20px;
		border-bottom: 1px solid var(--border);
		background: var(--surface);
		flex-shrink: 0;
		flex-wrap: wrap;
		gap: 12px;
	}

	.dp-header-left { display: flex; align-items: baseline; gap: 10px; }

	.dp-title {
		font-size: 1.125rem;
		font-weight: 700;
		letter-spacing: -0.02em;
		margin: 0;
		color: var(--text-primary);
	}

	.dp-conn-name {
		font-size: 0.75rem;
		font-family: var(--font-mono);
		color: var(--text-muted);
	}

	.dp-tabs { display: flex; gap: 4px; }

	.dp-tab {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		padding: 6px 14px;
		background: none;
		border: 1px solid var(--border);
		border-radius: var(--radius-md);
		cursor: pointer;
		font-size: 0.8125rem;
		font-weight: 500;
		color: var(--text-secondary);
		transition: background 80ms, color 80ms, border-color 80ms;
	}

	.dp-tab:hover { background: var(--surface-subtle); color: var(--text-primary); }
	.dp-tab.active { background: var(--brand-subtle); color: var(--brand);
		border-color: color-mix(in srgb, var(--brand) 40%, transparent); }

	/* Live diff body */
	.dp-body {
		display: grid;
		grid-template-columns: 320px 1fr;
		flex: 1;
		overflow: hidden;
	}

	.dp-selector {
		display: flex;
		flex-direction: column;
		gap: 14px;
		padding: 16px;
		border-right: 1px solid var(--border);
		overflow-y: auto;
		background: var(--surface);
	}

	.dp-current-schema {
		background: var(--surface-subtle);
		border: 1px solid var(--border);
		border-radius: var(--radius-lg);
		overflow: hidden;
	}

	.dp-cs-header {
		padding: 8px 12px;
		background: var(--surface);
		border-bottom: 1px solid var(--border);
	}

	.dp-cs-label {
		font-size: 0.6875rem;
		font-weight: 600;
		letter-spacing: 0.05em;
		text-transform: uppercase;
		color: var(--text-muted);
	}

	.dp-cs-body {
		display: flex;
		flex-direction: column;
		gap: 3px;
		padding: 10px 12px;
	}

	.dp-cs-name { font-size: 0.875rem; font-weight: 600; color: var(--text-primary); }
	.dp-cs-meta { font-size: 0.6875rem; font-family: var(--font-mono); color: var(--text-muted); }
	.dp-cs-pg   { font-size: 0.6875rem; color: var(--text-muted); }

	.dp-result {
		flex: 1;
		overflow: hidden;
		display: flex;
		flex-direction: column;
	}

	/* Loading */
	.dp-loading {
		display: flex;
		align-items: center;
		justify-content: center;
		height: 100%;
	}

	.dp-loading-inner { display: flex; flex-direction: column; align-items: center; gap: 12px; }
	.dp-loading-icon { color: var(--brand); }
	.dp-loading-text { font-size: 0.875rem; color: var(--text-muted); margin: 0; }

	/* History diff */
	.dp-history {
		flex: 1;
		overflow: hidden;
		display: flex;
		flex-direction: column;
	}

	.dp-history-controls {
		padding: 20px;
		border-bottom: 1px solid var(--border);
		background: var(--surface);
		flex-shrink: 0;
	}

	.dp-history-title {
		font-size: 1rem;
		font-weight: 700;
		letter-spacing: -0.02em;
		margin: 0 0 4px;
	}

	.dp-history-hint {
		font-size: 0.8125rem;
		color: var(--text-muted);
		margin: 0 0 16px;
		line-height: 1.5;
	}

	.dp-history-selects {
		display: flex;
		align-items: flex-end;
		gap: 10px;
		flex-wrap: wrap;
	}

	.dp-history-field { display: flex; flex-direction: column; gap: 5px; flex: 1; min-width: 180px; }
	.dp-history-field .input { font-family: var(--font-mono); font-size: 0.8125rem; }

	.dp-history-arrow {
		font-size: 1.25rem;
		color: var(--text-muted);
		padding-bottom: 8px;
		flex-shrink: 0;
	}

	.dp-history-run-btn {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		padding: 7px 18px;
		background: var(--brand);
		color: white;
		border: none;
		border-radius: var(--radius-md);
		cursor: pointer;
		font-size: 0.875rem;
		font-weight: 600;
		white-space: nowrap;
		margin-bottom: 1px;
		transition: background 100ms;
	}
	.dp-history-run-btn:hover:not(:disabled) { background: var(--brand-hover); }
	.dp-history-run-btn:disabled { opacity: 0.45; cursor: not-allowed; }

	.dp-history-result { flex: 1; overflow: hidden; display: flex; flex-direction: column; }

	/* Responsive */
	@media (max-width: 768px) {
		.dp-body { grid-template-columns: 1fr; }
		.dp-selector { border-right: none; border-bottom: 1px solid var(--border); max-height: 320px; }
	}
</style>