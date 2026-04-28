<!-- src/lib/components/backups/BackupItem.svelte -->
<script lang="ts">
	import type { Backup } from '$lib/api/backups';
	import { formatBytes, formatRelativeTime, formatDateTime } from '$lib/utils/format';
	import Badge from '$lib/components/ui/Badge.svelte';

	interface Props {
		backup: Backup;
		selected?: boolean;
		onselect?: () => void;
		onrestore?: () => void;
		ondelete?: () => void;
		ondownload?: () => void;
	}

	let { backup: b, selected = false, onselect, onrestore, ondelete, ondownload }: Props = $props();

	const statusMeta: Record<string, { variant: 'success' | 'error' | 'warning' | 'neutral' | 'brand'; label: string }> = {
		completed: { variant: 'success', label: 'Completed' },
		failed:    { variant: 'error',   label: 'Failed'    },
		pending:   { variant: 'neutral', label: 'Pending'   },
		running:   { variant: 'brand',   label: 'Running'   },
		restored:  { variant: 'warning', label: 'Restored'  },
	};

	const meta = $derived(statusMeta[b.status] ?? { variant: 'neutral' as const, label: b.status });
	const isRestored = $derived(b.status === 'restored');
</script>

<div class="backup-item" class:selected class:restored={isRestored}>
	<button class="bi-main" onclick={onselect} aria-pressed={selected}>
		<div class="bi-icon">
			{#if b.status === 'running'}
				<svg class="animate-spin" xmlns="http://www.w3.org/2000/svg" width="16" height="16"
					viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"
					stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
					<path d="M21 12a9 9 0 1 1-6.219-8.56"/>
				</svg>
			{:else if b.status === 'completed' || b.status === 'restored'}
				<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24"
					fill="none" stroke="currentColor" stroke-width="2"
					stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
					<path d="M20 16V7a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v9m16 0-3.33-3.33a2 2 0 0 0-2.83 0L12 15"/>
					<path d="m2 16 3.33-3.33a2 2 0 0 1 2.83 0L10 14"/>
				</svg>
			{:else}
				<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24"
					fill="none" stroke="currentColor" stroke-width="2"
					stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
					<circle cx="12" cy="12" r="10"/>
					<line x1="12" y1="8" x2="12" y2="12"/>
					<line x1="12" y1="16" x2="12.01" y2="16"/>
				</svg>
			{/if}
		</div>

		<div class="bi-info">
			<div class="bi-top">
				<span class="bi-label">{b.label}</span>
				<Badge variant={meta.variant}>{meta.label}</Badge>
				<span class="bi-format">{b.format.toUpperCase()}</span>
			</div>
			<div class="bi-meta">
				<span class="bi-time" title={formatDateTime(b.created_at)}>
					{formatRelativeTime(b.created_at)}
				</span>
				{#if b.size_bytes}
					<span class="bi-sep">·</span>
					<span class="bi-size">{formatBytes(b.size_bytes)}</span>
				{/if}
				{#if b.total_rows}
					<span class="bi-sep">·</span>
					<span class="bi-rows">{b.total_rows.toLocaleString()} rows</span>
				{/if}
				{#if b.part_count > 1}
					<span class="bi-sep">·</span>
					<span class="bi-parts">{b.part_count} parts</span>
				{/if}
			</div>
		</div>

		<svg class="bi-chevron" xmlns="http://www.w3.org/2000/svg" width="12" height="12"
			viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"
			stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
			<polyline points="9 18 15 12 9 6"/>
		</svg>
	</button>

	<!-- Quick actions -->
	<div class="bi-actions">
		{#if b.status === 'completed' && ondownload}
			<button class="bi-action" onclick={ondownload} title="Download" aria-label="Download backup">
				<svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24"
					fill="none" stroke="currentColor" stroke-width="2"
					stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
					<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
					<polyline points="7 10 12 15 17 10"/>
					<line x1="12" y1="15" x2="12" y2="3"/>
				</svg>
			</button>
		{/if}
		{#if b.status === 'completed' && onrestore}
			<button class="bi-action bi-restore" onclick={onrestore} title="Restore" aria-label="Restore backup">
				<svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24"
					fill="none" stroke="currentColor" stroke-width="2"
					stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
					<polyline points="1 4 1 10 7 10"/>
					<path d="M3.51 15a9 9 0 1 0 .49-3.84"/>
				</svg>
			</button>
		{/if}
		{#if ondelete}
			<button class="bi-action bi-delete" onclick={ondelete} title="Delete" aria-label="Delete backup">
				<svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24"
					fill="none" stroke="currentColor" stroke-width="2"
					stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
					<polyline points="3 6 5 6 21 6"/>
					<path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/>
				</svg>
			</button>
		{/if}
	</div>
</div>

<style>
	.backup-item {
		display: flex;
		align-items: stretch;
		border-bottom: 1px solid var(--border);
		transition: background 60ms ease;
	}

	.backup-item:last-child { border-bottom: none; }
	.backup-item:hover { background: var(--surface-subtle); }
	.backup-item.selected { background: var(--brand-subtle); }
	.backup-item.restored { opacity: 0.7; }

	.bi-main {
		display: flex;
		align-items: center;
		gap: 10px;
		flex: 1;
		padding: 10px 14px;
		background: none;
		border: none;
		cursor: pointer;
		text-align: left;
		min-width: 0;
	}

	.bi-icon {
		flex-shrink: 0;
		width: 28px;
		height: 28px;
		border-radius: var(--radius-md);
		background: var(--surface-subtle);
		border: 1px solid var(--border);
		display: flex;
		align-items: center;
		justify-content: center;
		color: var(--text-muted);
	}

	.selected .bi-icon { background: var(--brand-subtle); color: var(--brand); border-color: color-mix(in srgb, var(--brand) 30%, transparent); }

	.bi-info { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 3px; }

	.bi-top { display: flex; align-items: center; gap: 7px; flex-wrap: wrap; }

	.bi-label {
		font-size: 0.8125rem;
		font-weight: 500;
		color: var(--text-primary);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.bi-format {
		font-size: 0.5625rem;
		font-weight: 700;
		font-family: var(--font-mono);
		letter-spacing: 0.05em;
		color: var(--text-muted);
		background: var(--surface-subtle);
		border: 1px solid var(--border);
		border-radius: var(--radius-xs);
		padding: 1px 5px;
	}

	.bi-meta { display: flex; align-items: center; gap: 5px; font-size: 0.6875rem; color: var(--text-muted); }
	.bi-sep { opacity: 0.4; }

	.bi-chevron {
		flex-shrink: 0;
		color: var(--text-muted);
		opacity: 0.4;
		transition: opacity 80ms;
	}
	.backup-item:hover .bi-chevron,
	.backup-item.selected .bi-chevron { opacity: 1; }

	.bi-actions {
		display: flex;
		align-items: center;
		gap: 2px;
		padding: 0 8px;
		opacity: 0;
		transition: opacity 100ms ease;
	}

	.backup-item:hover .bi-actions { opacity: 1; }

	.bi-action {
		display: flex;
		align-items: center;
		justify-content: center;
		width: 28px;
		height: 28px;
		background: none;
		border: 1px solid transparent;
		border-radius: var(--radius-md);
		cursor: pointer;
		color: var(--text-muted);
		transition: color 80ms, background 80ms, border-color 80ms;
	}
	.bi-action:hover { color: var(--text-primary); background: var(--surface); border-color: var(--border); }
	.bi-restore:hover { color: var(--success); background: var(--success-subtle); border-color: color-mix(in srgb, var(--success) 30%, transparent); }
	.bi-delete:hover  { color: var(--error);   background: var(--error-subtle);   border-color: color-mix(in srgb, var(--error)   30%, transparent); }
</style>
