<!-- src/lib/components/migrations/MigrationDetail.svelte -->
<script lang="ts">
	import {
		applyMigration,
		rollbackMigration,
		deleteMigration,
		exportMigration,
		resolveConflict,
		type Migration,
		type ConflictResolutionStrategy,
	} from '$lib/api/migrations';
	import { CalyphantError } from '$lib/api/client';
	import { formatDateTime, formatRelativeTime } from '$lib/utils/format';
	import { toasts } from '$lib/stores/toasts.svelte';
	import { copyToClipboard } from '$lib/utils/clipboard';

	import Badge from '$lib/components/ui/Badge.svelte';
	import Button from '$lib/components/ui/Button.svelte';
	import CodeBlock from '$lib/components/ui/CodeBlock.svelte';
	import ConfirmDialog from '$lib/components/ui/ConfirmDialog.svelte';
	import ConflictReport from './ConflictReport.svelte';

	interface Props {
		migration: Migration;
		connectionId: string;
		onUpdated: (m: Migration) => void;
		onDeleted: (id: string) => void;
	}

	let { migration: m, connectionId, onUpdated, onDeleted }: Props = $props();

	let applying     = $state(false);
	let rollingBack  = $state(false);
	let deleting     = $state(false);
	let showDelete   = $state(false);
	let resolving    = $state<string | null>(null);
	let activeTab    = $state<'up' | 'down'>('up');
	let exporting    = $state(false);

	// Status
	const statusVariant = $derived(() => {
		if (m.applied)       return 'success' as const;
		if (m.has_conflict)  return 'error' as const;
		if (!m.syntax_valid) return 'warning' as const;
		if (m.error)         return 'error' as const;
		return 'neutral' as const;
	});

	const statusLabel = $derived(() => {
		if (m.rolled_back_at)  return 'Rolled back';
		if (m.applied)         return 'Applied';
		if (m.error)           return 'Error';
		if (m.has_conflict)    return 'Conflict';
		if (!m.syntax_valid)   return 'Invalid SQL';
		return 'Pending';
	});

	async function handleApply() {
		applying = true;
		try {
			const updated = await applyMigration(connectionId, m.id, { force_apply: false });
			toasts.success('Migration applied');
			onUpdated(updated);
		} catch (err) {
			if (err instanceof CalyphantError) {
				toasts.error('Apply failed', { description: err.message });
			} else {
				toasts.error('Apply failed');
			}
		} finally {
			applying = false;
		}
	}

	async function handleRollback() {
		rollingBack = true;
		try {
			const updated = await rollbackMigration(connectionId, m.id);
			toasts.success('Migration rolled back');
			onUpdated(updated);
		} catch (err) {
			if (err instanceof CalyphantError) {
				toasts.error('Rollback failed', { description: err.message });
			} else {
				toasts.error('Rollback failed');
			}
		} finally {
			rollingBack = false;
		}
	}

	async function handleDelete() {
		deleting = true;
		try {
			await deleteMigration(connectionId, m.id);
			toasts.success('Migration deleted');
			onDeleted(m.id);
		} catch (err) {
			if (err instanceof CalyphantError) {
				toasts.error('Delete failed', { description: err.message });
			}
		} finally {
			deleting = false;
			showDelete = false;
		}
	}

	async function handleExport() {
		exporting = true;
		try {
			const res = await exportMigration(connectionId, m.id);
			const blob = new Blob([res.content], { type: 'text/plain' });
			const url  = URL.createObjectURL(blob);
			const a    = document.createElement('a');
			a.href     = url;
			a.download = res.filename;
			a.click();
			URL.revokeObjectURL(url);
			toasts.success('Exported as Alembic file');
		} catch {
			toasts.error('Export failed');
		} finally {
			exporting = false;
		}
	}

	async function handleResolve(conflictId: string, strategy: ConflictResolutionStrategy) {
		resolving = conflictId;
		try {
			const updated = await resolveConflict(connectionId, m.id, { strategy });
			toasts.success(`Conflict resolved (${strategy})`);
			onUpdated(updated);
		} catch (err) {
			if (err instanceof CalyphantError) {
				toasts.error('Resolve failed', { description: err.message });
			}
		} finally {
			resolving = null;
		}
	}

	async function copyVersion() {
		await copyToClipboard(m.version);
		toasts.success('Version copied');
	}

	const generatedByLabel: Record<string, string> = {
		manual:  'Manual',
		diff:    'Schema diff',
		ai:      'AI generated',
		auto:    'Auto-detected',
		restore: 'Restore',
	};
</script>

<div class="migration-detail">
	<!-- Header -->
	<div class="md-header">
		<div class="md-header-top">
			<h2 class="md-title">{m.label}</h2>
			<Badge variant={statusVariant()}>{statusLabel()}</Badge>
		</div>

		<div class="md-meta">
			<button class="md-version" onclick={copyVersion} title="Copy version">
				{m.version}
				<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10" viewBox="0 0 24 24"
					fill="none" stroke="currentColor" stroke-width="2"
					stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
					<rect x="9" y="9" width="13" height="13" rx="2" ry="2"/>
					<path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>
				</svg>
			</button>
			<span class="md-sep">·</span>
			<span class="md-source">{generatedByLabel[m.generated_by] ?? m.generated_by}</span>
			<span class="md-sep">·</span>
			<span class="md-time" title={formatDateTime(m.created_at)}>
				{formatRelativeTime(m.created_at)}
			</span>
			{#if !m.syntax_valid}
				<span class="md-sep">·</span>
				<span class="md-syntax-warn">
					<svg xmlns="http://www.w3.org/2000/svg" width="11" height="11" viewBox="0 0 24 24"
						fill="none" stroke="currentColor" stroke-width="2.5"
						stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
						<path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/>
					</svg>
					Syntax warning
				</span>
			{/if}
		</div>

		<!-- Applied / rolled back timestamps -->
		{#if m.applied_at}
			<div class="md-applied-info">
				<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24"
					fill="none" stroke="currentColor" stroke-width="2"
					stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
					<polyline points="20 6 9 17 4 12"/>
				</svg>
				Applied {formatDateTime(m.applied_at)}
				{#if m.rolled_back_at}
					· Rolled back {formatDateTime(m.rolled_back_at)}
				{/if}
			</div>
		{/if}

		<!-- Error banner -->
		{#if m.error}
			<div class="md-error-banner">
				<svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24"
					fill="none" stroke="currentColor" stroke-width="2"
					stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
					<circle cx="12" cy="12" r="10"/>
					<line x1="12" y1="8" x2="12" y2="12"/>
					<line x1="12" y1="16" x2="12.01" y2="16"/>
				</svg>
				<code class="md-error-text">{m.error}</code>
			</div>
		{/if}
	</div>

	<!-- Conflicts -->
	{#if m.has_conflict && m.conflict_report}
		<div class="md-section">
			<ConflictReport
				conflicts={Array.isArray(m.conflict_report) ? m.conflict_report : [m.conflict_report]}
				onresolve={handleResolve}
				resolving={resolving}
			/>
		</div>
	{/if}

	<!-- SQL tabs -->
	<div class="md-sql-section">
		<div class="md-sql-tabs">
			<button
				class="md-sql-tab"
				class:active={activeTab === 'up'}
				onclick={() => (activeTab = 'up')}
			>UP SQL</button>
			{#if m.down_sql}
				<button
					class="md-sql-tab"
					class:active={activeTab === 'down'}
					onclick={() => (activeTab = 'down')}
				>DOWN SQL</button>
			{/if}
		</div>

		<CodeBlock
			code={activeTab === 'up' ? m.up_sql : (m.down_sql ?? '')}
			language="sql"
			showLineNumbers
			maxHeight="320px"
		/>
	</div>

	<!-- Actions -->
	<div class="md-actions">
		{#if !m.applied}
			<Button
				variant="primary"
				loading={applying}
				disabled={applying || m.has_conflict || !m.syntax_valid}
				onclick={handleApply}
				title={m.has_conflict ? 'Resolve conflicts first' : m.syntax_valid ? 'Apply migration' : 'Fix SQL errors first'}
			>
				<svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24"
					fill="none" stroke="currentColor" stroke-width="2.5"
					stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
					<polyline points="5 3 19 12 5 21 5 3"/>
				</svg>
				{applying ? 'Applying…' : 'Apply'}
			</Button>
		{:else if m.down_sql && !m.rolled_back_at}
			<Button
				variant="secondary"
				loading={rollingBack}
				disabled={rollingBack}
				onclick={handleRollback}
			>
				<svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24"
					fill="none" stroke="currentColor" stroke-width="2.5"
					stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
					<polyline points="1 4 1 10 7 10"/>
					<path d="M3.51 15a9 9 0 1 0 .49-3.84"/>
				</svg>
				{rollingBack ? 'Rolling back…' : 'Rollback'}
			</Button>
		{/if}

		<Button
			variant="ghost"
			loading={exporting}
			onclick={handleExport}
			title="Export as Alembic .py file"
		>
			<svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24"
				fill="none" stroke="currentColor" stroke-width="2"
				stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
				<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
				<polyline points="7 10 12 15 17 10"/>
				<line x1="12" y1="15" x2="12" y2="3"/>
			</svg>
			Export
		</Button>

		{#if !m.applied}
			<Button
				variant="danger-ghost"
				onclick={() => (showDelete = true)}
			>
				<svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24"
					fill="none" stroke="currentColor" stroke-width="2"
					stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
					<polyline points="3 6 5 6 21 6"/>
					<path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/>
					<path d="M10 11v6M14 11v6"/>
				</svg>
				Delete
			</Button>
		{/if}
	</div>
</div>

<!-- Delete confirm -->
<ConfirmDialog
	open={showDelete}
	title="Delete migration?"
	description="This will permanently remove the migration record. Only unapplied migrations can be deleted."
	confirmLabel="Delete migration"
	loading={deleting}
	onconfirm={handleDelete}
	oncancel={() => (showDelete = false)}
/>

<style>
	.migration-detail {
		display: flex;
		flex-direction: column;
		height: 100%;
		overflow: hidden;
	}

	/* Header */
	.md-header {
		padding: 20px 20px 0;
		display: flex;
		flex-direction: column;
		gap: 8px;
		flex-shrink: 0;
	}

	.md-header-top {
		display: flex;
		align-items: flex-start;
		gap: 10px;
	}

	.md-title {
		flex: 1;
		font-size: 1rem;
		font-weight: 700;
		color: var(--text-primary);
		margin: 0;
		letter-spacing: -0.02em;
		line-height: 1.3;
		word-break: break-word;
	}

	.md-meta {
		display: flex;
		align-items: center;
		gap: 5px;
		flex-wrap: wrap;
	}

	.md-version {
		display: inline-flex;
		align-items: center;
		gap: 4px;
		font-family: var(--font-mono);
		font-size: 0.6875rem;
		color: var(--text-muted);
		background: var(--surface-subtle);
		border: 1px solid var(--border);
		border-radius: var(--radius-sm);
		padding: 1px 6px;
		cursor: pointer;
		transition: color 100ms ease, border-color 100ms ease;
	}

	.md-version:hover {
		color: var(--brand);
		border-color: color-mix(in srgb, var(--brand) 40%, transparent);
	}

	.md-source, .md-time {
		font-size: 0.6875rem;
		color: var(--text-muted);
	}

	.md-sep { font-size: 0.6875rem; color: var(--text-muted); opacity: 0.4; }

	.md-syntax-warn {
		display: flex;
		align-items: center;
		gap: 3px;
		font-size: 0.6875rem;
		color: var(--warning);
	}

	.md-applied-info {
		display: flex;
		align-items: center;
		gap: 6px;
		font-size: 0.75rem;
		color: var(--success);
	}

	.md-error-banner {
		display: flex;
		align-items: flex-start;
		gap: 8px;
		padding: 8px 12px;
		background: var(--error-subtle);
		border: 1px solid color-mix(in srgb, var(--error) 30%, transparent);
		border-radius: var(--radius-md);
		color: var(--error);
	}

	.md-error-text {
		font-family: var(--font-mono);
		font-size: 0.75rem;
		background: none;
		border: none;
		padding: 0;
		color: inherit;
		word-break: break-all;
	}

	/* Conflicts section */
	.md-section {
		padding: 12px 20px 0;
		flex-shrink: 0;
	}

	/* SQL section */
	.md-sql-section {
		flex: 1;
		min-height: 0;
		overflow: hidden;
		padding: 16px 20px 0;
		display: flex;
		flex-direction: column;
		gap: 0;
	}

	.md-sql-tabs {
		display: flex;
		border-bottom: 1px solid var(--border);
		flex-shrink: 0;
	}

	.md-sql-tab {
		padding: 6px 14px;
		background: none;
		border: none;
		border-bottom: 2px solid transparent;
		cursor: pointer;
		font-size: 0.75rem;
		font-weight: 600;
		font-family: var(--font-mono);
		letter-spacing: 0.03em;
		color: var(--text-muted);
		transition: color 100ms ease, border-color 100ms ease;
		margin-bottom: -1px;
	}

	.md-sql-tab:hover { color: var(--text-primary); }
	.md-sql-tab.active { color: var(--brand); border-color: var(--brand); }

	/* Override CodeBlock to fill remaining height */
	.md-sql-section :global(.code-block) {
		flex: 1;
		border-radius: 0;
		border-left: none;
		border-right: none;
		border-bottom: none;
	}

	/* Actions */
	.md-actions {
		display: flex;
		align-items: center;
		gap: 8px;
		padding: 14px 20px;
		border-top: 1px solid var(--border);
		flex-shrink: 0;
		background: var(--surface);
	}
</style>
