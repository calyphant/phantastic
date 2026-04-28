<!-- src/lib/components/diff/DiffChangeRow.svelte -->
<script lang="ts">
	import type { DiffChange } from '$lib/api/schema-intelligence';
	import Badge from '$lib/components/ui/Badge.svelte';
	import { copyToClipboard } from '$lib/utils/clipboard';
	import { toasts } from '$lib/stores/toasts.svelte';

	interface Props {
		change: DiffChange;
		expanded?: boolean;
		ontoggle?: () => void;
	}

	let { change, expanded = false, ontoggle }: Props = $props();

	const kindMeta: Record<string, { label: string; variant: 'success' | 'error' | 'warning' | 'neutral' | 'brand' }> = {
		table_created:          { label: 'CREATE TABLE',     variant: 'success' },
		table_dropped:          { label: 'DROP TABLE',       variant: 'error'   },
		table_renamed:          { label: 'RENAME TABLE',     variant: 'warning' },
		column_added:           { label: 'ADD COLUMN',       variant: 'success' },
		column_dropped:         { label: 'DROP COLUMN',      variant: 'error'   },
		column_altered:         { label: 'ALTER COLUMN',     variant: 'warning' },
		index_created:          { label: 'CREATE INDEX',     variant: 'success' },
		index_dropped:          { label: 'DROP INDEX',       variant: 'error'   },
		fk_added:               { label: 'ADD FK',           variant: 'success' },
		constraint_dropped:     { label: 'DROP CONSTRAINT',  variant: 'error'   },
		check_constraint_added: { label: 'ADD CHECK',        variant: 'brand'   },
		unique_constraint_added:{ label: 'ADD UNIQUE',       variant: 'brand'   },
		enum_created:           { label: 'CREATE ENUM',      variant: 'success' },
		enum_dropped:           { label: 'DROP ENUM',        variant: 'error'   },
		enum_value_added:       { label: 'ADD ENUM VALUE',   variant: 'success' },
		enum_value_renamed:     { label: 'RENAME ENUM VALUE',variant: 'warning' },
		table_comment_set:      { label: 'SET COMMENT',      variant: 'neutral' },
		column_comment_set:     { label: 'SET COMMENT',      variant: 'neutral' },
	};

	const meta = $derived(
		kindMeta[change.kind] ?? { label: change.kind.replace(/_/g, ' ').toUpperCase(), variant: 'neutral' as const }
	);

	async function copySql() {
		await copyToClipboard(change.sql);
		toasts.success('SQL copied');
	}
</script>

<div class="dcr" class:destructive={change.is_destructive} class:expanded>
	<button class="dcr-header" onclick={ontoggle} aria-expanded={expanded}>
		<span class="dcr-indicator" class:destructive={change.is_destructive}></span>

		<Badge variant={meta.variant}>{meta.label}</Badge>

		<span class="dcr-object">
			{#if change.table_name && change.object_name !== change.table_name}
				<span class="dcr-table">{change.table_name}</span>
				<span class="dcr-sep" aria-hidden="true">.</span>
			{/if}
			<span class="dcr-name">{change.object_name}</span>
		</span>

		{#if change.detail}
			<span class="dcr-detail">{change.detail}</span>
		{/if}

		{#if change.is_destructive}
			<span class="dcr-destructive-badge" title="Destructive change">
				<svg xmlns="http://www.w3.org/2000/svg" width="11" height="11" viewBox="0 0 24 24"
					fill="none" stroke="currentColor" stroke-width="2.5"
					stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
					<path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/>
					<line x1="12" y1="9" x2="12" y2="13"/>
					<line x1="12" y1="17" x2="12.01" y2="17"/>
				</svg>
				Destructive
			</span>
		{/if}

		<svg
			class="dcr-chevron"
			class:open={expanded}
			xmlns="http://www.w3.org/2000/svg" width="12" height="12"
			viewBox="0 0 24 24" fill="none" stroke="currentColor"
			stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"
			aria-hidden="true"
		>
			<polyline points="6 9 12 15 18 9"/>
		</svg>
	</button>

	{#if expanded && change.sql}
		<div class="dcr-sql">
			<div class="dcr-sql-header">
				<span class="dcr-sql-label">Generated SQL</span>
				<button class="dcr-copy-btn" onclick={copySql}>
					<svg xmlns="http://www.w3.org/2000/svg" width="11" height="11" viewBox="0 0 24 24"
						fill="none" stroke="currentColor" stroke-width="2"
						stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
						<rect x="9" y="9" width="13" height="13" rx="2" ry="2"/>
						<path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>
					</svg>
					Copy
				</button>
			</div>
			<pre class="dcr-sql-code">{change.sql}</pre>
		</div>
	{/if}
</div>

<style>
	.dcr {
		border-bottom: 1px solid var(--border);
		transition: background 60ms ease;
	}

	.dcr:last-child { border-bottom: none; }
	.dcr:hover { background: var(--surface-subtle); }
	.dcr.destructive { background: color-mix(in srgb, var(--error) 2%, transparent); }
	.dcr.destructive:hover { background: color-mix(in srgb, var(--error) 4%, transparent); }

	.dcr-header {
		display: flex;
		align-items: center;
		gap: 8px;
		width: 100%;
		padding: 9px 14px;
		background: none;
		border: none;
		cursor: pointer;
		text-align: left;
		flex-wrap: wrap;
	}

	.dcr-indicator {
		flex-shrink: 0;
		width: 6px;
		height: 6px;
		border-radius: 50%;
		background: var(--success);
	}
	.dcr-indicator.destructive { background: var(--error); }

	.dcr-object {
		display: flex;
		align-items: center;
		gap: 1px;
		font-family: var(--font-mono);
		font-size: 0.8125rem;
		flex: 1;
		min-width: 0;
	}

	.dcr-table { color: var(--text-muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
	.dcr-sep { color: var(--text-muted); }
	.dcr-name { color: var(--text-primary); font-weight: 500; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

	.dcr-detail {
		font-size: 0.6875rem;
		color: var(--text-muted);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		max-width: 200px;
	}

	.dcr-destructive-badge {
		display: inline-flex;
		align-items: center;
		gap: 4px;
		font-size: 0.625rem;
		font-weight: 600;
		color: var(--error);
		background: var(--error-subtle);
		border: 1px solid color-mix(in srgb, var(--error) 25%, transparent);
		border-radius: var(--radius-xs);
		padding: 2px 6px;
		flex-shrink: 0;
	}

	.dcr-chevron {
		flex-shrink: 0;
		color: var(--text-muted);
		margin-left: auto;
		transition: transform 180ms var(--ease-out);
	}
	.dcr-chevron.open { transform: rotate(180deg); }

	/* SQL block */
	.dcr-sql {
		border-top: 1px solid var(--border);
		background: var(--surface-subtle);
	}

	.dcr-sql-header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: 6px 14px;
		border-bottom: 1px solid var(--border);
	}

	.dcr-sql-label {
		font-size: 0.625rem;
		font-weight: 600;
		letter-spacing: 0.06em;
		text-transform: uppercase;
		color: var(--text-muted);
	}

	.dcr-copy-btn {
		display: inline-flex;
		align-items: center;
		gap: 4px;
		padding: 2px 8px;
		font-size: 0.625rem;
		font-weight: 500;
		background: var(--surface);
		border: 1px solid var(--border);
		border-radius: var(--radius-sm);
		cursor: pointer;
		color: var(--text-muted);
		transition: color 80ms, background 80ms;
	}
	.dcr-copy-btn:hover { color: var(--text-primary); background: var(--surface); }

	.dcr-sql-code {
		font-family: var(--font-mono);
		font-size: 0.75rem;
		color: var(--text-primary);
		padding: 10px 14px;
		margin: 0;
		white-space: pre-wrap;
		word-break: break-all;
		line-height: 1.6;
	}
</style>
