<!-- src/lib/components/table-editor/SchemaGrid.svelte -->
<script lang="ts">
	import { workspace } from '$lib/stores/workspace.svelte';
	import type { TableInfo } from '$lib/api/schema';
	
	import StructureColumns from '../schema/structure/StructureColumns.svelte';
	import StructureForeignKeys from '../schema/structure/StructureForeignKeys.svelte';
	import StructureIndexes from '../schema/structure/StructureIndexes.svelte';
	import StructureConstraints from '../schema/structure/StructureConstraints.svelte';

	interface Props {
		connectionId: string;
		tableName: string;
		schemaName?: string;
		tableInfo?: TableInfo | null;
		onschemachanged?: () => void;
	}

	let { connectionId, tableName, schemaName = 'public', tableInfo, onschemachanged }: Props = $props();

	let loading = $derived(!tableInfo);

	const columns = $derived(tableInfo?.columns ?? []);
	const tableColumns = $derived(columns.map(c => c.name));
	const foreignKeys = $derived(tableInfo?.foreign_keys ?? []);
	const indexes = $derived(tableInfo?.indexes ?? []);
	const uniqueConstraints = $derived(tableInfo?.unique_constraints ?? []);
	const checkConstraints = $derived(tableInfo?.check_constraints ?? []);

	const allTables = $derived(workspace.schema.snapshot?.tables ?? []);
</script>

<div class="schema-structure-wrap">
	{#if loading}
		<div class="ss-skeleton">
			<div class="skeleton-header">
				<div class="skeleton-title shimmer"></div>
				<div class="skeleton-btn shimmer"></div>
			</div>
			
			<div class="skeleton-card">
				<div class="skeleton-row header"></div>
				<div class="skeleton-row shimmer"></div>
				<div class="skeleton-row shimmer"></div>
				<div class="skeleton-row shimmer"></div>
				<div class="skeleton-row shimmer"></div>
				<div class="skeleton-row shimmer"></div>
			</div>
			
			<div class="skeleton-header">
				<div class="skeleton-title shimmer"></div>
				<div class="skeleton-btn shimmer" style="width: 80px;"></div>
			</div>
			
			<div class="skeleton-card">
				<div class="skeleton-row header"></div>
				<div class="skeleton-row shimmer"></div>
				<div class="skeleton-row shimmer"></div>
			</div>
		</div>
	{:else}
		<div class="ss-container">
			<StructureColumns
				{connectionId}
				{tableName}
				{schemaName}
				{columns}
				{onschemachanged}
			/>

			<StructureForeignKeys
				{connectionId}
				{tableName}
				{schemaName}
				{foreignKeys}
				{allTables}
				{onschemachanged}
			/>

			<StructureIndexes
				{connectionId}
				{tableName}
				{schemaName}
				{indexes}
				{tableColumns}
				{onschemachanged}
			/>

			<StructureConstraints
				{connectionId}
				{tableName}
				{schemaName}
				{tableColumns}
				{uniqueConstraints}
				{checkConstraints}
				{onschemachanged}
			/>
		</div>
	{/if}
</div>

<style>
	.schema-structure-wrap {
		flex: 1;
		overflow-y: auto;
		background: var(--bg-body);
		padding: 24px;
	}

	/* ── Skeleton Interface ── */
	.ss-skeleton {
		display: flex;
		flex-direction: column;
		max-width: 1200px;
		margin: 0 auto;
		gap: 32px;
	}

	.skeleton-header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		margin-bottom: -16px;
	}

	.skeleton-title {
		width: 180px;
		height: 20px;
		border-radius: var(--radius-sm);
	}

	.skeleton-btn {
		width: 120px;
		height: 32px;
		border-radius: var(--radius-md);
	}

	.skeleton-card {
		background: var(--surface);
		border: 1px solid var(--border);
		border-radius: var(--radius-lg);
		overflow: hidden;
		display: flex;
		flex-direction: column;
	}

	.skeleton-row {
		height: 44px;
		border-bottom: 1px solid var(--border-subtle);
		background: var(--surface);
	}
	.skeleton-row:last-child { border-bottom: none; }

	.skeleton-row.header {
		background: var(--surface-subtle);
		height: 36px;
		border-bottom: 1px solid var(--border);
	}

	/* CSS Shimmer Animation */
	.shimmer {
		background: linear-gradient(
			90deg,
			var(--surface-subtle) 25%,
			var(--border-subtle) 50%,
			var(--surface-subtle) 75%
		);
		background-size: 200% 100%;
		animation: skeleton-shimmer 1.5s infinite linear;
	}

	@keyframes skeleton-shimmer {
		0% { background-position: -200% 0; }
		100% { background-position: 200% 0; }
	}

	/* ── Normal Container ── */
	.ss-container {
		display: flex;
		flex-direction: column;
		max-width: 1200px;
		margin: 0 auto;
	}
</style>
