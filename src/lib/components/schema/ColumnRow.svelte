<!-- src/lib/components/schema/ColumnRow.svelte -->
<script lang="ts">
	import type { ColumnInfo } from '$lib/api/schema';

	interface Props {
		column: ColumnInfo;
		isPk?: boolean;
		onEdit?: () => void;
		onDrop?: () => void;
		onComment?: () => void;
		draggable?: boolean;
	}

	let { column: col, isPk = false, onEdit, onDrop, onComment, draggable = false }: Props = $props();

	const typeColor = $derived(() => {
		const t = col.data_type.toLowerCase();
		if (t.includes('int') || t.includes('serial') || t.includes('numeric') || t.includes('float') || t.includes('double') || t.includes('real')) return 'var(--dv-index)';
		if (t.includes('char') || t.includes('text') || t === 'citext') return 'var(--dv-relation)';
		if (t.includes('bool')) return 'var(--success)';
		if (t.includes('timestamp') || t.includes('date') || t.includes('time') || t.includes('interval')) return 'var(--warning)';
		if (t.includes('json')) return 'var(--dv-table)';
		if (t.includes('uuid')) return 'var(--pulse)';
		if (t.includes('vector') || t.includes('halfvec')) return 'var(--pulse)';
		return 'var(--text-muted)';
	});
</script>

<div class="column-row" class:is-pk={isPk} role="row">
	<!-- PK indicator -->
	{#if isPk}
		<span class="cr-pk-icon" title="Primary key" aria-label="Primary key">🔑</span>
	{:else}
		<span class="cr-pk-placeholder" aria-hidden="true"></span>
	{/if}

	<!-- Column name -->
	<span class="cr-name" title={col.name}>{col.name}</span>

	<!-- Data type -->
	<code class="cr-type" style="color: {typeColor()};" title={col.data_type}>
		{#if col.is_array}[]{/if}{col.data_type}
	</code>

	<!-- Nullable -->
	<div class="cr-drag-handle" class:draggable={draggable}>
		{#if draggable}
			<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24"
				fill="none" stroke="currentColor" stroke-width="2"
				stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
				<circle cx="9" cy="5" r="1"/><circle cx="9" cy="12" r="1"/><circle cx="9" cy="19" r="1"/>
				<circle cx="15" cy="5" r="1"/><circle cx="15" cy="12" r="1"/><circle cx="15" cy="19" r="1"/>
			</svg>
		{/if}
	</div>
	<span class="cr-nullable" class:not-null={!col.nullable}>
		{col.nullable ? 'null' : 'not null'}
	</span>

	<!-- Default -->
	{#if col.default}
		<code class="cr-default" title="Default: {col.default}">= {col.default}</code>
	{:else}
		<span class="cr-default-empty" aria-hidden="true"></span>
	{/if}

	<!-- Comment -->
	{#if col.comment}
		<button class="cr-comment-btn" onclick={onComment} title={col.comment} aria-label="Edit comment">
			<svg xmlns="http://www.w3.org/2000/svg" width="11" height="11" viewBox="0 0 24 24"
				fill="none" stroke="currentColor" stroke-width="2"
				stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
				<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>
			</svg>
		</button>
	{:else}
		<span class="cr-comment-empty" aria-hidden="true"></span>
	{/if}

	<!-- Actions -->
	<div class="cr-actions">
		{#if onEdit}
			<button class="cr-action-btn" onclick={onEdit} title="Edit column" aria-label="Edit {col.name}">
				<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24"
					fill="none" stroke="currentColor" stroke-width="2"
					stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
					<path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/>
					<path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/>
				</svg>
			</button>
		{/if}
		{#if onDrop && !isPk}
			<button class="cr-action-btn cr-drop-btn" onclick={onDrop} title="Drop column" aria-label="Drop {col.name}">
				<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24"
					fill="none" stroke="currentColor" stroke-width="2"
					stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
					<polyline points="3 6 5 6 21 6"/>
					<path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/>
					<path d="M10 11v6M14 11v6"/>
				</svg>
			</button>
		{/if}
	</div>
</div>

<style>
	.column-row {
		display: grid;
		grid-template-columns: 20px 1fr 120px 70px 100px 20px auto;
		align-items: center;
		gap: 8px;
		padding: 6px 12px;
		border-radius: var(--radius-sm);
		transition: background 60ms ease;
		min-width: 0;
	}

	.column-row:hover { background: var(--surface-subtle); }
	.column-row.is-pk { background: color-mix(in srgb, var(--brand) 4%, transparent); }

	.cr-pk-icon { font-size: 0.625rem; text-align: center; }
	.cr-pk-placeholder { width: 20px; }

	.cr-name {
		font-family: var(--font-mono);
		font-size: 0.8125rem;
		font-weight: 500;
		color: var(--text-primary);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.cr-type {
		font-family: var(--font-mono);
		font-size: 0.6875rem;
		font-weight: 500;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		background: none;
		border: none;
		padding: 0;
	}

	.cr-nullable {
		font-size: 0.625rem;
		color: var(--text-muted);
		font-family: var(--font-mono);
	}
	.cr-nullable.not-null { color: var(--text-secondary); font-weight: 500; }

	.cr-default {
		font-family: var(--font-mono);
		font-size: 0.625rem;
		color: var(--text-muted);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		background: none;
		border: none;
		padding: 0;
	}
	.cr-default-empty { display: block; }

	.cr-comment-btn {
		background: none;
		border: none;
		padding: 2px;
		cursor: pointer;
		color: var(--brand);
		opacity: 0.6;
		border-radius: var(--radius-xs);
		display: flex;
		transition: opacity 80ms;
	}
	.cr-comment-btn:hover { opacity: 1; }

	.cr-comment-empty { display: block; width: 20px; }

	.cr-actions {
		display: flex;
		gap: 2px;
		opacity: 0;
		transition: opacity 80ms ease;
	}

	.column-row:hover .cr-actions { opacity: 1; }

	.cr-action-btn {
		display: flex;
		align-items: center;
		justify-content: center;
		width: 22px;
		height: 22px;
		background: none;
		border: 1px solid transparent;
		border-radius: var(--radius-sm);
		cursor: pointer;
		color: var(--text-muted);
		transition: color 80ms, background 80ms, border-color 80ms;
	}

	.cr-action-btn:hover {
		color: var(--text-primary);
		background: var(--surface);
		border-color: var(--border);
	}

	.cr-drop-btn:hover {
		color: var(--error);
		background: var(--error-subtle);
		border-color: color-mix(in srgb, var(--error) 30%, transparent);
	}
</style>
