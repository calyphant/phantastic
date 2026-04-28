<!-- src/lib/components/schema/SchemaTree.svelte -->
<script lang="ts">
	import { workspace } from '$lib/stores/workspace.svelte';
	import { getSchemaSnapshot } from '$lib/api/schema';
	import Skeleton from '$lib/components/ui/Skeleton.svelte';
	import SchemaTreeItem from './SchemaTreeItem.svelte';

	interface Props {
		connectionId: string;
	}

	let { connectionId }: Props = $props();

	let search = $state('');

	// Filter tables by search
	const filteredTables = $derived(() => {
		const q = search.trim().toLowerCase();
		const tables = workspace.tables;
		if (!q) return tables;
		return tables.filter(t =>
			t.name.toLowerCase().includes(q) ||
			t.columns.some(c => c.name.toLowerCase().includes(q))
		);
	});

	const filteredEnums = $derived(() => {
		const q = search.trim().toLowerCase();
		const enums = workspace.enums;
		if (!q) return enums;
		return enums.filter(e => e.name.toLowerCase().includes(q));
	});

	async function refresh() {
		workspace.setSchemaLoading(true);
		try {
			const snapshot = await getSchemaSnapshot(connectionId);
			workspace.setSchemaSnapshot(snapshot);
		} catch (err) {
			console.error(err);
			workspace.setSchemaError(err instanceof Error ? err.message : 'Failed to refresh schema');
		}
	}

	function clearSearch() {
		search = '';
	}

	const tableCount = $derived(workspace.tables.length);
	const viewCount  = $derived(workspace.tables.filter(t => t.kind !== 'table').length);
</script>

<div class="schema-tree">
	<!-- ── Search ── -->
	<div class="tree-search-wrap">
		<svg class="tree-search-icon" xmlns="http://www.w3.org/2000/svg" width="12" height="12"
			viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"
			stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
			<circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>
		</svg>
		<input
			type="search"
			class="tree-search"
			placeholder="Search tables…"
			bind:value={search}
			aria-label="Search schema objects"
		/>
		{#if search}
			<button
				type="button"
				class="tree-search-clear"
				onclick={clearSearch}
				aria-label="Clear search"
			>
				<svg xmlns="http://www.w3.org/2000/svg" width="11" height="11" viewBox="0 0 24 24"
					fill="none" stroke="currentColor" stroke-width="2.5"
					stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
					<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
				</svg>
			</button>
		{/if}
	</div>

	<!-- ── Loading skeletons ── -->
	{#if workspace.schema.isLoading}
		<div class="tree-loading">
			{#each Array(6) as _, i (i)}
				<div class="sk-row" style="padding-left: {i % 3 === 0 ? 6 : 22}px">
					<Skeleton width="16px" height="16px" radius="3px" />
					<Skeleton width="{40 + Math.random() * 40}%" height="13px" />
				</div>
			{/each}
		</div>

	<!-- ── Error ── -->
	{:else if workspace.schema.error}
		<div class="tree-error">
			<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24"
				fill="none" stroke="currentColor" stroke-width="2"
				stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
				<circle cx="12" cy="12" r="10"/>
				<line x1="12" y1="8" x2="12" y2="12"/>
				<line x1="12" y1="16" x2="12.01" y2="16"/>
			</svg>
			<span>{workspace.schema.error}</span>
			<button class="retry-btn" onclick={refresh}>Retry</button>
		</div>

	<!-- ── Content ── -->
	{:else if workspace.schema.snapshot}
		<div class="tree-body">
			<!-- Tables section -->
			{#if filteredTables().length > 0}
				<div class="tree-section">
					<div class="tree-section-header">
						<span class="tree-section-label">Tables</span>
						<span class="tree-section-count">{filteredTables().length}</span>
						{#if !search}
							<span class="tree-section-count muted">{viewCount > 0 ? `+${viewCount} views` : ''}</span>
						{/if}
					</div>
					<div class="tree-items">
						{#each filteredTables() as table (table.name)}
							<SchemaTreeItem
								{table}
								{connectionId}
								selected={workspace.schema.selectedTable === table.name}
							/>
						{/each}
					</div>
				</div>
			{/if}

			<!-- Enums section -->
			{#if filteredEnums().length > 0}
				<div class="tree-section">
					<div class="tree-section-header">
						<span class="tree-section-label">Enums</span>
						<span class="tree-section-count">{filteredEnums().length}</span>
					</div>
					<div class="tree-items">
						{#each filteredEnums() as en (en.name)}
							<div class="enum-item" title="{en.values.join(', ')}">
								<span class="enum-badge" aria-hidden="true">E</span>
								<span class="enum-name">{en.name}</span>
								<span class="enum-values">{en.values.length} values</span>
							</div>
						{/each}
					</div>
				</div>
			{/if}

			<!-- Empty search result -->
			{#if filteredTables().length === 0 && filteredEnums().length === 0 && search}
				<div class="tree-empty-search">
					No results for "<strong>{search}</strong>"
				</div>
			{/if}

			<!-- Truly empty schema -->
			{#if tableCount === 0 && !search}
				<div class="tree-empty">
					<svg xmlns="http://www.w3.org/2000/svg" width="28" height="28" viewBox="0 0 24 24"
						fill="none" stroke="currentColor" stroke-width="1.5"
						stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
						<ellipse cx="12" cy="5" rx="9" ry="3"/>
						<path d="M3 5v14a9 3 0 0 0 18 0V5"/>
						<path d="M3 12a9 3 0 0 0 18 0"/>
					</svg>
					<span>No tables found</span>
				</div>
			{/if}
		</div>
	{:else}
		<!-- Not loaded yet -->
		<div class="tree-empty">
			<span>Schema not loaded</span>
			<button class="retry-btn" onclick={refresh}>Load</button>
		</div>
	{/if}

	<!-- ── Footer: refresh + collapse all ── -->
	<div class="tree-footer">
		<button class="tree-footer-btn" onclick={refresh} title="Refresh schema" aria-label="Refresh schema">
			<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24"
				fill="none" stroke="currentColor" stroke-width="2.5"
				stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
				<polyline points="23 4 23 10 17 10"/>
				<path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/>
			</svg>
			Refresh
		</button>

		{#if workspace.schema.expandedTables.size > 0}
			<button class="tree-footer-btn" onclick={() => workspace.collapseAll()} aria-label="Collapse all">
				<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24"
					fill="none" stroke="currentColor" stroke-width="2.5"
					stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
					<polyline points="4 9 4 4 9 4"/><polyline points="20 9 20 4 15 4"/>
					<polyline points="4 15 4 20 9 20"/><polyline points="20 15 20 20 15 20"/>
				</svg>
				Collapse
			</button>
		{/if}

		{#if workspace.schema.lastRefreshedAt}
			<span class="tree-footer-ts">
				{new Date(workspace.schema.lastRefreshedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
			</span>
		{/if}
	</div>
</div>

<style>
	.schema-tree {
		display: flex;
		flex-direction: column;
		height: 100%;
		min-height: 0;
	}

	/* ── Search ── */
	.tree-search-wrap {
		position: relative;
		display: flex;
		align-items: center;
		padding: 8px 8px 6px;
		flex-shrink: 0;
	}

	.tree-search-icon {
		position: absolute;
		left: 18px;
		color: var(--text-muted);
		pointer-events: none;
	}

	.tree-search {
		width: 100%;
		padding: 5px 10px 5px 28px;
		font-size: 0.75rem;
		background: var(--surface-subtle);
		border: 1px solid var(--border);
		border-radius: var(--radius-md);
		color: var(--text-primary);
		outline: none;
		transition: border-color 120ms ease, box-shadow 120ms ease;
	}

	.tree-search::placeholder { color: var(--text-muted); }

	.tree-search:focus {
		border-color: var(--brand);
		box-shadow: 0 0 0 2px var(--focus-ring);
	}

	.tree-search-clear {
		position: absolute;
		right: 16px;
		background: none;
		border: none;
		padding: 2px;
		cursor: pointer;
		color: var(--text-muted);
		display: flex;
		border-radius: var(--radius-xs);
		transition: color 100ms ease;
	}

	.tree-search-clear:hover { color: var(--text-primary); }

	/* ── Body ── */
	.tree-body {
		flex: 1;
		overflow-y: auto;
		overflow-x: hidden;
		padding: 4px 6px;
		display: flex;
		flex-direction: column;
		gap: 8px;
	}

	/* ── Loading ── */
	.tree-loading {
		display: flex;
		flex-direction: column;
		gap: 6px;
		padding: 8px;
		flex: 1;
	}

	.sk-row {
		display: flex;
		align-items: center;
		gap: 6px;
	}

	/* ── Error ── */
	.tree-error {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 8px;
		padding: 24px 16px;
		color: var(--error);
		font-size: 0.75rem;
		text-align: center;
		flex: 1;
	}

	/* ── Empty ── */
	.tree-empty {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 8px;
		padding: 32px 16px;
		color: var(--text-muted);
		font-size: 0.75rem;
		text-align: center;
		opacity: 0.6;
		flex: 1;
	}

	.tree-empty-search {
		padding: 16px 8px;
		font-size: 0.75rem;
		color: var(--text-muted);
		text-align: center;
	}

	.tree-empty-search strong { color: var(--text-secondary); }

	.retry-btn {
		background: none;
		border: 1px solid var(--border);
		border-radius: var(--radius-sm);
		padding: 3px 8px;
		font-size: 0.6875rem;
		cursor: pointer;
		color: var(--text-secondary);
		transition: background 100ms ease;
	}
	.retry-btn:hover { background: var(--surface-subtle); }

	/* ── Section ── */
	.tree-section {
		display: flex;
		flex-direction: column;
		gap: 2px;
	}

	.tree-section-header {
		display: flex;
		align-items: center;
		gap: 6px;
		padding: 4px 6px 2px;
	}

	.tree-section-label {
		font-size: 0.625rem;
		font-weight: 600;
		letter-spacing: 0.07em;
		text-transform: uppercase;
		color: var(--text-muted);
	}

	.tree-section-count {
		font-size: 0.625rem;
		font-family: var(--font-mono);
		color: var(--text-muted);
		background: var(--surface-subtle);
		border: 1px solid var(--border);
		border-radius: 999px;
		padding: 0 5px;
		line-height: 1.6;
	}

	.tree-section-count.muted { opacity: 0.6; }

	.tree-items {
		display: flex;
		flex-direction: column;
		gap: 1px;
	}

	/* ── Enum items ── */
	.enum-item {
		display: flex;
		align-items: center;
		gap: 6px;
		padding: 4px 8px;
		border-radius: var(--radius-md);
		font-size: 0.75rem;
		cursor: default;
		transition: background 100ms ease;
	}

	.enum-item:hover { background: var(--surface-subtle); }

	.enum-badge {
		flex-shrink: 0;
		width: 16px;
		height: 16px;
		border-radius: 3px;
		border: 1px solid color-mix(in srgb, var(--dv-index) 30%, transparent);
		background: color-mix(in srgb, var(--dv-index) 12%, transparent);
		color: var(--dv-index);
		font-size: 0.5625rem;
		font-weight: 700;
		font-family: var(--font-mono);
		display: flex;
		align-items: center;
		justify-content: center;
	}

	.enum-name {
		flex: 1;
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		color: var(--text-primary);
		font-family: var(--font-mono);
	}

	.enum-values {
		font-size: 0.625rem;
		color: var(--text-muted);
		flex-shrink: 0;
	}

	/* ── Footer ── */
	.tree-footer {
		display: flex;
		align-items: center;
		gap: 4px;
		padding: 6px 8px;
		border-top: 1px solid var(--border);
		flex-shrink: 0;
	}

	.tree-footer-btn {
		display: flex;
		align-items: center;
		gap: 4px;
		background: none;
		border: none;
		padding: 3px 6px;
		border-radius: var(--radius-sm);
		font-size: 0.625rem;
		color: var(--text-muted);
		cursor: pointer;
		transition: color 100ms ease, background 100ms ease;
	}

	.tree-footer-btn:hover {
		color: var(--text-primary);
		background: var(--surface-subtle);
	}

	.tree-footer-ts {
		margin-left: auto;
		font-size: 0.5625rem;
		font-family: var(--font-mono);
		color: var(--text-muted);
		opacity: 0.7;
	}
</style>
