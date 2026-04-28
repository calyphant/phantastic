<!-- src/lib/components/table-editor/SchemaAsSqlView.svelte -->
<script lang="ts">
	import type { TableInfo } from '$lib/api/schema';
	import CodeBlock from '$lib/components/ui/CodeBlock.svelte';
	import { toasts } from '$lib/stores/toasts.svelte';

	interface Props {
		connectionId: string;
		tableName: string;
		schemaName?: string;
		tableInfo?: TableInfo | null;
	}

	let { connectionId, tableName, schemaName = 'public', tableInfo }: Props = $props();

	let loading = $derived(!tableInfo);

	// Generate CREATE TABLE SQL from TableInfo
	const createTableSql = $derived.by(() => {
		if (!tableInfo) return '';
		const t = tableInfo;
		const lines: string[] = [];

		lines.push(`CREATE TABLE "${t.schema}"."${t.name}" (`);

		const colDefs: string[] = [];
		for (const col of t.columns) {
			let def = `  "${col.name}" ${col.data_type}`;
			if (col.is_array) def = `  "${col.name}" ${col.element_type ?? col.data_type}[]`;
			if (col.default) def += ` DEFAULT ${col.default}`;
			if (!col.nullable) def += ` NOT NULL`;
			colDefs.push(def);
		}

		// Primary key
		if (t.primary_key.length > 0) {
			const pkCols = t.primary_key.map(c => `"${c}"`).join(', ');
			colDefs.push(`  CONSTRAINT "${t.name}_pkey" PRIMARY KEY (${pkCols})`);
		}

		// Foreign keys
		for (const fk of t.foreign_keys) {
			const srcCols = fk.columns.map(c => `"${c}"`).join(', ');
			const refCols = fk.ref_columns.map(c => `"${c}"`).join(', ');
			let fkLine = `  CONSTRAINT "${fk.name}"`;
			fkLine += `\n    FOREIGN KEY (${srcCols})`;
			fkLine += `\n    REFERENCES "${schemaName}"."${fk.ref_table}"(${refCols})`;
			if (fk.on_delete && fk.on_delete !== 'NO ACTION') fkLine += `\n    ON DELETE ${fk.on_delete}`;
			if (fk.on_update && fk.on_update !== 'NO ACTION') fkLine += `\n    ON UPDATE ${fk.on_update}`;
			colDefs.push(fkLine);
		}

		lines.push(colDefs.join(',\n'));
		lines.push(');');

		// Indexes (non-PK)
		for (const idx of t.indexes) {
			if (idx.name.endsWith('_pkey')) continue;
			const cols = idx.columns.map(c => `"${c}"`).join(', ');
			let idxLine = `\nCREATE`;
			if (idx.unique) idxLine += ' UNIQUE';
			idxLine += ` INDEX "${idx.name}"`;
			idxLine += ` ON "${t.schema}"."${t.name}"`;
			if (idx.method && idx.method !== 'btree') idxLine += ` USING ${idx.method}`;
			idxLine += ` (${cols})`;
			if (idx.predicate) idxLine += ` WHERE ${idx.predicate}`;
			idxLine += ';';
			lines.push(idxLine);
		}

		return lines.join('\n');
	});

	async function copyToClipboard() {
		try {
			await navigator.clipboard.writeText(createTableSql);
			toasts.success('SQL copied to clipboard');
		} catch {
			toasts.error('Failed to copy');
		}
	}

	function openInQueryEditor() {
		const url = `/connections/${connectionId}/query?sql=${encodeURIComponent(createTableSql)}`;
		window.open(url, '_self');
	}


</script>

<div class="sql-view">
	{#if loading}
		<div class="sqlv-loading">
			<div class="sqlv-skeleton-toolbar shimmer">
				<div class="sqlv-skeleton-btn"></div>
				<div style="display: flex; gap: 8px;">
					<div class="sqlv-skeleton-btn"></div>
					<div class="sqlv-skeleton-btn"></div>
				</div>
			</div>
			<div class="sqlv-skeleton-code shimmer">
				<div class="sqlv-skeleton-line" style="width: 30%; background: var(--border);"></div>
				<div class="sqlv-skeleton-line" style="width: 50%; background: var(--border-subtle);"></div>
				<div class="sqlv-skeleton-line" style="width: 40%; background: var(--border-subtle);"></div>
				<div class="sqlv-skeleton-line" style="width: 60%; background: var(--border-subtle);"></div>
				<div class="sqlv-skeleton-line" style="width: 20%; background: var(--border);"></div>
			</div>
		</div>
	{:else if createTableSql}
		<!-- Toolbar -->
		<div class="sqlv-toolbar">
			<div class="sqlv-toolbar-left">
				<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24"
					fill="none" stroke="currentColor" stroke-width="2"
					stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
					<polyline points="4 17 10 11 4 5"/><line x1="12" y1="19" x2="20" y2="19"/>
				</svg>
				<span class="sqlv-title">CREATE TABLE — <code>{tableName}</code></span>
			</div>
			<div class="sqlv-toolbar-right">
				<button class="sqlv-btn" onclick={copyToClipboard} title="Copy SQL">
					<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24"
						fill="none" stroke="currentColor" stroke-width="2"
						stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
						<rect x="9" y="9" width="13" height="13" rx="2" ry="2"/>
						<path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>
					</svg>
					Copy
				</button>
				<button class="sqlv-btn" onclick={openInQueryEditor} title="Open in Query Editor">
					<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24"
						fill="none" stroke="currentColor" stroke-width="2"
						stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
						<path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>
						<polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/>
					</svg>
					Open in Editor
				</button>
			</div>
		</div>

		<!-- SQL block -->
		<div class="sqlv-code">
			<CodeBlock
				code={createTableSql}
				language="sql"
				showLineNumbers
				maxHeight="none"
			/>
		</div>

		<!-- Info footer -->
		<div class="sqlv-info">
			<span>{tableInfo?.columns.length ?? 0} columns</span>
			<span class="sqlv-dot">·</span>
			<span>{tableInfo?.foreign_keys.length ?? 0} FK{(tableInfo?.foreign_keys.length ?? 0) !== 1 ? 's' : ''}</span>
			<span class="sqlv-dot">·</span>
			<span>{tableInfo?.indexes.length ?? 0} indexes</span>
		</div>
	{:else}
		<div class="sqlv-empty">Could not generate SQL for this table.</div>
	{/if}
</div>

<style>
	.sql-view {
		display: flex; flex-direction: column;
		height: 100%; overflow: auto;
		background: var(--surface);
	}

	.sqlv-loading {
		display: flex; flex-direction: column; padding: 24px; gap: 16px;
		height: 100%;
	}
	
	.sqlv-skeleton-toolbar {
		height: 44px;
		border-radius: var(--radius-md);
		background: var(--surface-subtle);
		display: flex; align-items: center; justify-content: space-between;
		padding: 0 16px;
	}
	
	.sqlv-skeleton-btn { height: 28px; width: 80px; border-radius: var(--radius-sm); }
	
	.sqlv-skeleton-code {
		flex: 1; border-radius: var(--radius-md);
		background: var(--surface-subtle);
		display: flex; flex-direction: column; gap: 12px;
		padding: 24px;
	}
	
	.sqlv-skeleton-line { height: 16px; border-radius: 4px; }
	
	.shimmer {
		background: linear-gradient(90deg, var(--surface-subtle) 25%, var(--border-subtle) 50%, var(--surface-subtle) 75%);
		background-size: 200% 100%;
		animation: shimmer 1.5s infinite linear;
	}
	
	@keyframes shimmer { 0% { background-position: -200% 0; } 100% { background-position: 200% 0; } }

	.sqlv-toolbar {
		display: flex; align-items: center; justify-content: space-between;
		padding: 8px 14px;
		background: var(--surface-subtle);
		border-bottom: 1px solid var(--border);
		flex-shrink: 0;
	}

	.sqlv-toolbar-left {
		display: flex; align-items: center; gap: 7px;
		color: var(--text-secondary);
	}
	.sqlv-title {
		font-size: 0.8125rem; font-weight: 600; color: var(--text-secondary);
	}
	.sqlv-title code { font-size: 0.75rem; font-weight: 600; color: var(--brand); background: none; border: none; padding: 0; }

	.sqlv-toolbar-right { display: flex; gap: 4px; }

	.sqlv-btn {
		display: inline-flex; align-items: center; gap: 5px;
		padding: 5px 10px; height: 28px;
		background: none; border: 1px solid var(--border);
		border-radius: var(--radius-md); cursor: pointer;
		font-size: 0.75rem; font-weight: 500; color: var(--text-secondary);
		transition: background 80ms, color 80ms;
	}
	.sqlv-btn:hover { background: var(--surface); color: var(--text-primary); }

	.sqlv-code { flex: 1; min-height: 0; }
	.sqlv-code :global(.code-block) {
		border-radius: 0; border: none; height: 100%;
	}

	.sqlv-info {
		display: flex; align-items: center; gap: 8px;
		padding: 8px 14px;
		border-top: 1px solid var(--border);
		background: var(--surface-subtle);
		font-size: 0.6875rem; font-family: var(--font-mono); color: var(--text-muted);
		flex-shrink: 0;
	}
	.sqlv-dot { color: var(--border-strong); }

	.sqlv-empty {
		display: flex; justify-content: center; align-items: center;
		padding: 48px; color: var(--text-muted); font-size: 0.8125rem;
	}
</style>
