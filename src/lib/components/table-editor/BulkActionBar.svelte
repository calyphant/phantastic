<!-- src/lib/components/table-editor/BulkActionBar.svelte -->
<script lang="ts">
	interface Props {
		selectedCount: number;
		totalCount: number;
		ondelete: () => void;
		onclearselection: () => void;
		onselectall: () => void;
		deleting?: boolean;
	}

	let {
		selectedCount,
		totalCount,
		ondelete,
		onclearselection,
		onselectall,
		deleting = false,
	}: Props = $props();
</script>

<div class="bulk-bar" role="toolbar" aria-label="Bulk actions">
	<div class="bulk-bar-left">
		<button class="bulk-clear-btn" onclick={onclearselection} aria-label="Clear selection">
			<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24"
				fill="none" stroke="currentColor" stroke-width="2.5"
				stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
				<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
			</svg>
		</button>

		<span class="bulk-count">
			<strong>{selectedCount.toLocaleString()}</strong>
			{selectedCount === 1 ? 'row' : 'rows'} selected
		</span>

		{#if selectedCount < totalCount}
			<button class="bulk-select-all-btn" onclick={onselectall}>
				Select all {totalCount.toLocaleString()} rows
			</button>
		{/if}
	</div>

	<div class="bulk-bar-right">
		<button
			class="bulk-action-btn danger"
			onclick={ondelete}
			disabled={deleting}
			aria-label="Delete selected rows"
		>
			{#if deleting}
				<svg class="animate-spin" xmlns="http://www.w3.org/2000/svg" width="13" height="13"
					viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3"
					stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
					<path d="M21 12a9 9 0 1 1-6.219-8.56"/>
				</svg>
				Deleting…
			{:else}
				<svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24"
					fill="none" stroke="currentColor" stroke-width="2"
					stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
					<polyline points="3 6 5 6 21 6"/>
					<path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/>
					<path d="M10 11v6M14 11v6"/>
					<path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/>
				</svg>
				Delete {selectedCount.toLocaleString()} {selectedCount === 1 ? 'row' : 'rows'}
			{/if}
		</button>
	</div>
</div>

<style>
	.bulk-bar {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
		padding: 6px 12px;
		background: var(--brand-subtle);
		border-bottom: 1px solid color-mix(in srgb, var(--brand) 30%, transparent);
		flex-shrink: 0;
		animation: fade-in-down 150ms var(--ease-out);
	}

	.bulk-bar-left {
		display: flex;
		align-items: center;
		gap: 10px;
	}

	.bulk-clear-btn {
		width: 24px;
		height: 24px;
		display: flex;
		align-items: center;
		justify-content: center;
		background: none;
		border: 1px solid color-mix(in srgb, var(--brand) 40%, transparent);
		border-radius: var(--radius-sm);
		cursor: pointer;
		color: var(--brand);
		transition: background 100ms ease;
	}

	.bulk-clear-btn:hover { background: var(--surface); }

	.bulk-count {
		font-size: 0.8125rem;
		color: var(--brand);
	}

	.bulk-count strong {
		font-weight: 700;
		color: var(--brand);
	}

	.bulk-select-all-btn {
		background: none;
		border: none;
		padding: 0;
		font-size: 0.75rem;
		color: var(--brand);
		cursor: pointer;
		text-decoration: underline;
		text-underline-offset: 2px;
		opacity: 0.75;
		transition: opacity 100ms ease;
	}

	.bulk-select-all-btn:hover { opacity: 1; }

	.bulk-bar-right {
		display: flex;
		align-items: center;
		gap: 8px;
	}

	.bulk-action-btn {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		padding: 5px 12px;
		font-size: 0.75rem;
		font-weight: 500;
		border-radius: var(--radius-md);
		cursor: pointer;
		border: 1px solid transparent;
		transition: background 100ms ease, color 100ms ease;
	}

	.bulk-action-btn.danger {
		background: var(--error-subtle);
		color: var(--error);
		border-color: color-mix(in srgb, var(--error) 30%, transparent);
	}

	.bulk-action-btn.danger:hover:not(:disabled) {
		background: var(--error);
		color: white;
	}

	.bulk-action-btn:disabled { opacity: 0.5; cursor: not-allowed; }
</style>
