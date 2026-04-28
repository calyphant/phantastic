<!-- src/lib/components/table-editor/ExportMenu.svelte -->
<script lang="ts">
	import { untrack } from 'svelte';
	import { getTableCsvExportUrl, getTableJsonExportUrl, queryRows } from '$lib/api/tables';
	import { getAccessToken } from '$lib/api/client';
	import { PUBLIC_API_URL } from '$env/static/public';
	import * as XLSX from 'xlsx';

	interface Props {
		connectionId: string;
		tableName: string;
		schemaName?: string;
		totalRows: number;
	}

	let { connectionId, tableName, schemaName = 'public', totalRows }: Props = $props();

	let open = $state(false);
	let limit = $state(untrack(() => Math.min(totalRows, 100_000)));
	let prevTotalRows = $state(untrack(() => totalRows));
	let xlsxExporting = $state(false);
	let csvExporting  = $state(false);
	let jsonExporting = $state(false);

	$effect.pre(() => {
		if (totalRows !== prevTotalRows) {
			limit = Math.min(totalRows, 100_000);
			prevTotalRows = totalRows;
		}
	});

	function handleOutside(e: MouseEvent) {
		if (!(e.target as HTMLElement).closest('.export-menu')) open = false;
	}

	async function exportCsv() {
		csvExporting = true;
		try {
			const token = getAccessToken() ?? '';
			const url = getTableCsvExportUrl(PUBLIC_API_URL, connectionId, tableName, {
				schema_name: schemaName, limit, token
			});
			const res = await fetch(url, { headers: { 'Authorization': `Bearer ${token}` } });
			if (!res.ok) throw new Error('Export failed');
			const blob = await res.blob();
			const blobUrl = URL.createObjectURL(blob);
			const a = document.createElement('a');
			a.href = blobUrl;
			a.download = `${tableName}.csv`;
			a.click();
			URL.revokeObjectURL(blobUrl);
			open = false;
		} catch (e) {
			console.error('CSV export failed:', e);
		} finally {
			csvExporting = false;
		}
	}

	async function exportJson() {
		jsonExporting = true;
		try {
			const token = getAccessToken() ?? '';
			const url = getTableJsonExportUrl(PUBLIC_API_URL, connectionId, tableName, {
				schema_name: schemaName, limit, token
			});
			const res = await fetch(url, { headers: { 'Authorization': `Bearer ${token}` } });
			if (!res.ok) throw new Error('Export failed');
			const blob = await res.blob();
			const blobUrl = URL.createObjectURL(blob);
			const a = document.createElement('a');
			a.href = blobUrl;
			a.download = `${tableName}.json`;
			a.click();
			URL.revokeObjectURL(blobUrl);
			open = false;
		} catch (e) {
			console.error('JSON export failed:', e);
		} finally {
			jsonExporting = false;
		}
	}

	async function exportXlsx() {
		xlsxExporting = true;
		try {
			const res = await queryRows(connectionId, tableName, {
				filters: [], sort: [], limit, offset: 0,
			}, schemaName);

			const wb = XLSX.utils.book_new();
			const ws = XLSX.utils.json_to_sheet(res.rows, { header: res.columns });

			// Auto-size columns
			const colWidths = res.columns.map(col => {
				let maxLen = col.length;
				for (const row of res.rows) {
					const val = row[col];
					if (val != null) {
						const len = String(val).length;
						if (len > maxLen) maxLen = len;
					}
				}
				return { wch: Math.min(maxLen + 2, 50) };
			});
			ws['!cols'] = colWidths;

			XLSX.utils.book_append_sheet(wb, ws, tableName.slice(0, 31));

			const ts = new Date().toISOString().slice(0, 19).replace(/[:-]/g, '');
			XLSX.writeFile(wb, `${tableName}_${ts}.xlsx`);
			open = false;
		} catch (e: unknown) {
			console.error('XLSX export failed:', e);
		} finally {
			xlsxExporting = false;
		}
	}
</script>

<svelte:window onclick={handleOutside} />

<div class="export-menu">
	<button
		class="btn btn-ghost btn-sm"
		onclick={() => (open = !open)}
		aria-expanded={open}
		aria-haspopup="menu"
	>
		<svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24"
			fill="none" stroke="currentColor" stroke-width="2"
			stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
			<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
			<polyline points="7 10 12 15 17 10"/>
			<line x1="12" y1="15" x2="12" y2="3"/>
		</svg>
		Export
		<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10" viewBox="0 0 24 24"
			fill="none" stroke="currentColor" stroke-width="2.5"
			stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"
			class:open>
			<polyline points="6 9 12 15 18 9"/>
		</svg>
	</button>

	{#if open}
		<div class="export-dropdown" role="menu">
			<div class="export-dropdown-header">Export options</div>

			<div class="export-limit-row">
				<label for="export-limit" class="export-limit-label">Row limit</label>
				<input
					id="export-limit"
					type="number"
					class="export-limit-input"
					bind:value={limit}
					min={1}
					max={500_000}
				/>
			</div>

			<div class="export-divider"></div>

			<button class="export-item" role="menuitem" onclick={exportCsv} disabled={csvExporting}>
				<span class="export-item-icon csv" aria-hidden="true">CSV</span>
				<div class="export-item-info">
					<span class="export-item-label">
						{#if csvExporting}Exporting…{:else}Export as CSV{/if}
					</span>
					<span class="export-item-desc">Comma-separated values</span>
				</div>
				<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24"
					fill="none" stroke="currentColor" stroke-width="2"
					stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
					<path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>
					<polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/>
				</svg>
			</button>

			<button class="export-item" role="menuitem" onclick={exportJson} disabled={jsonExporting}>
				<span class="export-item-icon json" aria-hidden="true">JSON</span>
				<div class="export-item-info">
					<span class="export-item-label">
						{#if jsonExporting}Exporting…{:else}Export as JSON{/if}
					</span>
					<span class="export-item-desc">Newline-delimited JSON</span>
				</div>
				<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24"
					fill="none" stroke="currentColor" stroke-width="2"
					stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
					<path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>
					<polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/>
				</svg>
			</button>

			<button class="export-item" role="menuitem" onclick={exportXlsx} disabled={xlsxExporting}>
				<span class="export-item-icon xlsx" aria-hidden="true">XLS</span>
				<div class="export-item-info">
					<span class="export-item-label">
						{#if xlsxExporting}Exporting…{:else}Export as Excel{/if}
					</span>
					<span class="export-item-desc">XLSX spreadsheet</span>
				</div>
				<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24"
					fill="none" stroke="currentColor" stroke-width="2"
					stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
					<path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>
					<polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/>
				</svg>
			</button>
		</div>
	{/if}
</div>

<style>
	.export-menu { position: relative; }

	svg.open { transform: rotate(180deg); }

	.export-dropdown {
		position: absolute;
		top: calc(100% + 6px);
		right: 0;
		width: 240px;
		background: var(--surface);
		border: 1px solid var(--border);
		border-radius: var(--radius-lg);
		box-shadow: var(--shadow-lg);
		z-index: var(--z-dropdown);
		overflow: hidden;
		animation: scale-in 150ms var(--ease-out);
	}

	.export-dropdown-header {
		padding: 8px 12px 6px;
		font-size: 0.625rem;
		font-weight: 600;
		letter-spacing: 0.08em;
		text-transform: uppercase;
		color: var(--text-muted);
	}

	.export-limit-row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: 4px 12px 8px;
		gap: 8px;
	}

	.export-limit-label {
		font-size: 0.75rem;
		color: var(--text-secondary);
	}

	.export-limit-input {
		width: 90px;
		height: 26px;
		padding: 0 8px;
		font-size: 0.75rem;
		font-family: var(--font-mono);
		background: var(--surface-subtle);
		border: 1px solid var(--border);
		border-radius: var(--radius-sm);
		color: var(--text-primary);
		outline: none;
		text-align: right;
	}

	.export-limit-input:focus { border-color: var(--brand); }

	.export-divider {
		height: 1px;
		background: var(--border);
	}

	.export-item {
		display: flex;
		align-items: center;
		gap: 10px;
		width: 100%;
		padding: 10px 12px;
		background: none;
		border: none;
		cursor: pointer;
		transition: background 100ms ease;
		text-align: left;
	}

	.export-item:hover { background: var(--surface-subtle); }

	.export-item-icon {
		flex-shrink: 0;
		width: 32px;
		height: 32px;
		border-radius: var(--radius-md);
		display: flex;
		align-items: center;
		justify-content: center;
		font-size: 0.5625rem;
		font-weight: 700;
		font-family: var(--font-mono);
		letter-spacing: 0.02em;
	}

	.export-item-icon.csv {
		background: color-mix(in srgb, var(--success) 12%, transparent);
		color: var(--success);
		border: 1px solid color-mix(in srgb, var(--success) 25%, transparent);
	}

	.export-item-icon.json {
		background: color-mix(in srgb, var(--brand) 12%, transparent);
		color: var(--brand);
		border: 1px solid color-mix(in srgb, var(--brand) 25%, transparent);
	}

	.export-item-icon.xlsx {
		background: color-mix(in srgb, #217346 12%, transparent);
		color: #217346;
		border: 1px solid color-mix(in srgb, #217346 25%, transparent);
	}

	.export-item:disabled { opacity: 0.5; cursor: wait; }

	.export-item-info {
		flex: 1;
		display: flex;
		flex-direction: column;
		gap: 1px;
	}

	.export-item-label {
		font-size: 0.8125rem;
		font-weight: 500;
		color: var(--text-primary);
	}

	.export-item-desc {
		font-size: 0.6875rem;
		color: var(--text-muted);
	}

	.export-item svg { flex-shrink: 0; color: var(--text-muted); }
</style>
