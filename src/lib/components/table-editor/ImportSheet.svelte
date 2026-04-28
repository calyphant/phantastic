<!-- src/lib/components/table-editor/ImportSheet.svelte -->
<script lang="ts">
	import {
		parseImport,
		executeImport,
		listExcelSheets,
		type ParseImportResponse,
		type ColumnMapping,
		type ImportConflictStrategy,
	} from '$lib/api/tables';
	import { toasts } from '$lib/stores/toasts.svelte';
	import Button from '$lib/components/ui/Button.svelte';

	interface Props {
		open: boolean;
		connectionId: string;
		tableName: string;
		schemaName?: string;
		onclose: () => void;
		onimported: () => void;
	}

	let { open, connectionId, tableName, schemaName = 'public', onclose, onimported }: Props = $props();

	type Step = 'upload' | 'preview' | 'importing' | 'done';

	let step            = $state<Step>('upload');
	let file            = $state<File | null>(null);
	let dragOver        = $state(false);
	let parseResult     = $state<ParseImportResponse | null>(null);
	let mappings        = $state<ColumnMapping[]>([]);
	let strategy        = $state<ImportConflictStrategy>('skip');
	let sheetNames      = $state<string[]>([]);
	let selectedSheet   = $state('');
	let parsing         = $state(false);
	let importing       = $state(false);
	let importResult    = $state<{ inserted: number; updated: number; skipped: number; error_count: number } | null>(null);
	let parseError      = $state('');

	const STRATEGIES: { value: ImportConflictStrategy; label: string; desc: string }[] = [
		{ value: 'skip',      label: 'Skip',      desc: 'Leave existing rows unchanged' },
		{ value: 'overwrite', label: 'Overwrite', desc: 'Update existing rows' },
		{ value: 'error',     label: 'Error',     desc: 'Abort on any conflict' },
	];

	function reset() {
		step = 'upload';
		file = null;
		parseResult = null;
		mappings = [];
		sheetNames = [];
		selectedSheet = '';
		parsing = false;
		importing = false;
		importResult = null;
		parseError = '';
	}

	function handleClose() {
		reset();
		onclose();
	}

	function handleDrop(e: DragEvent) {
		e.preventDefault();
		dragOver = false;
		const dropped = e.dataTransfer?.files[0];
		if (dropped) selectFile(dropped);
	}

	function handleFileInput(e: Event) {
		const f = (e.target as HTMLInputElement).files?.[0];
		if (f) selectFile(f);
	}

	async function selectFile(f: File) {
		file = f;
		parseError = '';

		// Check if excel — need to list sheets first
		if (f.name.match(/\.(xlsx|xls)$/i)) {
			parsing = true;
			try {
				const res = await listExcelSheets(connectionId, { file: f });
				sheetNames = res.sheets;
				selectedSheet = res.default_sheet;
			} catch {
				parseError = 'Could not read Excel file.';
			} finally {
				parsing = false;
			}
		}

		await doParse(f);
	}

	async function doParse(f: File) {
		parsing = true;
		parseError = '';
		try {
			parseResult = await parseImport(connectionId, {
				file: f,
				table_name: tableName,
				schema_name: schemaName,
				sheet_name: selectedSheet || undefined,
			});
			mappings = parseResult.column_mappings.map(m => ({ ...m }));
			step = 'preview';
		} catch (e: unknown) {
			parseError = e instanceof Error ? e.message : 'Parse failed. Check your file format.';
		} finally {
			parsing = false;
		}
	}

	async function doImport() {
		if (!parseResult) return;
		importing = true;
		step = 'importing';
		try {
			const result = await executeImport(connectionId, {
				table_name: tableName,
				schema_name: schemaName,
				column_mappings: mappings.map(m => ({
					source_name: m.source_name,
					target_name: m.target_name,
					inferred_type: m.inferred_type,
					skip: m.skip,
				})),
				conflict_strategy: strategy,
				parse_session_id: parseResult.parse_session_id,
			});
			importResult = {
				inserted: result.inserted,
				updated: result.updated,
				skipped: result.skipped,
				error_count: result.error_count,
			};
			step = 'done';
			toasts.success(`Imported ${result.inserted.toLocaleString()} rows`);
		} catch (e: unknown) {
			toasts.error('Import failed', { description: e instanceof Error ? e.message : 'Unknown error' });
			step = 'preview';
		} finally {
			importing = false;
		}
	}

	function toggleSkip(i: number) {
		mappings = mappings.map((m, idx) => idx === i ? { ...m, skip: !m.skip } : m);
	}

	function handleKeydown(e: KeyboardEvent) {
		if (e.key === 'Escape') handleClose();
	}
</script>

{#if open}
	<div class="import-backdrop" onclick={handleClose} aria-hidden="true"></div>

	<div
		class="import-sheet"
		role="dialog"
		aria-modal="true"
		aria-label="Import data"
		onkeydown={handleKeydown}
		tabindex="-1"
	>
		<!-- Header -->
		<div class="import-header">
			<div class="import-header-left">
				<span class="import-header-icon" aria-hidden="true">
					<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24"
						fill="none" stroke="currentColor" stroke-width="2"
						stroke-linecap="round" stroke-linejoin="round">
						<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
						<polyline points="17 8 12 3 7 8"/>
						<line x1="12" y1="3" x2="12" y2="15"/>
					</svg>
				</span>
				<div>
					<h2 class="import-title">Import data</h2>
					<p class="import-subtitle">into <code>{tableName}</code></p>
				</div>
			</div>
			<button class="import-close" onclick={handleClose} aria-label="Close">
				<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24"
					fill="none" stroke="currentColor" stroke-width="2.5"
					stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
					<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
				</svg>
			</button>
		</div>

		<!-- Step: Upload -->
		{#if step === 'upload'}
			<div class="import-body">
				<!-- Drop zone -->
				<div
					class="drop-zone"
					class:drag-over={dragOver}
					ondragover={(e) => { e.preventDefault(); dragOver = true; }}
					ondragleave={() => (dragOver = false)}
					ondrop={handleDrop}
					role="presentation"
				>
					{#if parsing}
						<svg class="animate-spin drop-zone-icon" xmlns="http://www.w3.org/2000/svg" width="32" height="32"
							viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"
							stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
							<path d="M21 12a9 9 0 1 1-6.219-8.56"/>
						</svg>
						<p class="drop-zone-label">Parsing file…</p>
					{:else}
						<svg class="drop-zone-icon" xmlns="http://www.w3.org/2000/svg" width="32" height="32"
							viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"
							stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
							<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
							<polyline points="17 8 12 3 7 8"/>
							<line x1="12" y1="3" x2="12" y2="15"/>
						</svg>
						<p class="drop-zone-label">Drop file here or <label class="drop-zone-browse" for="file-input">browse</label></p>
						<p class="drop-zone-hint">CSV, JSON, NDJSON, XLSX · Max 50 MB · 500k rows</p>
						<input id="file-input" type="file" accept=".csv,.json,.ndjson,.xlsx,.xls" class="sr-only" onchange={handleFileInput} />
					{/if}
				</div>

				{#if parseError}
					<div class="import-error">{parseError}</div>
				{/if}
			</div>

		<!-- Step: Preview -->
		{:else if step === 'preview' && parseResult}
			<div class="import-body import-body-preview">
				<!-- Stats bar -->
				<div class="import-stats">
					{#if file}
						<span class="import-stat">
							<strong>{file.name}</strong>
						</span>
					{/if}
					{#if sheetNames.length > 1}
						<label class="import-stat" style="display: flex; gap: 4px; align-items: center;">
							Sheet:
							<select class="input input-sm" bind:value={selectedSheet} onchange={() => file && doParse(file)}>
								{#each sheetNames as n (n)}
									<option value={n}>{n}</option>
								{/each}
							</select>
						</label>
					{/if}
					<span class="import-stat">
						<strong>{parseResult.total_rows.toLocaleString()}</strong> rows detected
					</span>
					<span class="import-stat">
						<strong>{parseResult.column_mappings.length}</strong> columns
					</span>
					<span class="import-stat">
						<strong>{parseResult.format.toUpperCase()}</strong>
					</span>
					{#if parseResult.table_exists}
						<span class="import-stat exists">Table exists</span>
					{:else}
						<span class="import-stat new">New table will be created</span>
					{/if}
				</div>

				<!-- Column mappings -->
				<div class="mapping-section">
					<h3 class="mapping-title">Column mapping</h3>
					<div class="mapping-table">
						<div class="mapping-header">
							<span>Source column</span>
							<span>→ Target column</span>
							<span>Type</span>
							<span>Skip</span>
						</div>
						{#each mappings as mapping, i (i)}
							<div class="mapping-row" class:skipped={mapping.skip}>
								<span class="mapping-source">{mapping.source_name}</span>
								<span class="mapping-target">{mapping.target_name}</span>
								<span class="mapping-type">{mapping.inferred_type}</span>
								<button
									class="mapping-skip-btn"
									class:active={mapping.skip}
									onclick={() => toggleSkip(i)}
									aria-label="{mapping.skip ? 'Include' : 'Skip'} column {mapping.source_name}"
								>
									{mapping.skip ? 'Include' : 'Skip'}
								</button>
							</div>
						{/each}
					</div>
				</div>

				<!-- Conflict strategy -->
				{#if parseResult.table_exists}
					<div class="strategy-section">
						<h3 class="strategy-title">On conflict</h3>
						<div class="strategy-options">
							{#each STRATEGIES as s (s.value)}
								<label class="strategy-option" class:active={strategy === s.value}>
									<input type="radio" name="strategy" value={s.value} bind:group={strategy} class="sr-only" />
									<span class="strategy-label">{s.label}</span>
									<span class="strategy-desc">{s.desc}</span>
								</label>
							{/each}
						</div>
					</div>
				{/if}

				<!-- Warnings -->
				{#if parseResult.warnings.length > 0}
					<div class="import-warnings">
						{#each parseResult.warnings as w (w)}
							<div class="import-warning">⚠ {w}</div>
						{/each}
					</div>
				{/if}

				<!-- Sample -->
				<div class="sample-section">
					<h3 class="mapping-title">Preview (first 5 rows)</h3>
					<div class="sample-scroll">
						<table class="sample-table">
							<thead>
								<tr>
									{#each mappings.filter(m => !m.skip) as m (m.source_name)}
										<th>{m.source_name}</th>
									{/each}
								</tr>
							</thead>
							<tbody>
								{#each parseResult.sample_rows.slice(0, 5) as row, i (i)}
									<tr>
										{#each mappings.filter(m => !m.skip) as m (m.source_name)}
											<td>{String(row[m.source_name] ?? '')}</td>
										{/each}
									</tr>
								{/each}
							</tbody>
						</table>
					</div>
				</div>
			</div>

		<!-- Step: Importing -->
		{:else if step === 'importing'}
			<div class="import-body import-body-center">
				<svg class="animate-spin import-progress-icon" xmlns="http://www.w3.org/2000/svg" width="40" height="40"
					viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"
					stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
					<path d="M21 12a9 9 0 1 1-6.219-8.56"/>
				</svg>
				<p class="import-progress-label">Importing {parseResult?.total_rows.toLocaleString()} rows…</p>
				<p class="import-progress-sub">This may take a moment for large files</p>
			</div>

		<!-- Step: Done -->
		{:else if step === 'done' && importResult}
			<div class="import-body import-body-center">
				<span class="import-done-icon" aria-hidden="true">
					<svg xmlns="http://www.w3.org/2000/svg" width="36" height="36" viewBox="0 0 24 24"
						fill="none" stroke="currentColor" stroke-width="2"
						stroke-linecap="round" stroke-linejoin="round">
						<polyline points="20 6 9 17 4 12"/>
					</svg>
				</span>
				<p class="import-done-title">Import complete</p>
				<div class="import-done-stats">
					<div class="import-done-stat">
						<span class="import-done-num success">{importResult.inserted.toLocaleString()}</span>
						<span>inserted</span>
					</div>
					<div class="import-done-stat">
						<span class="import-done-num brand">{importResult.updated.toLocaleString()}</span>
						<span>updated</span>
					</div>
					<div class="import-done-stat">
						<span class="import-done-num muted">{importResult.skipped.toLocaleString()}</span>
						<span>skipped</span>
					</div>
					{#if importResult.error_count > 0}
						<div class="import-done-stat">
							<span class="import-done-num error">{importResult.error_count.toLocaleString()}</span>
							<span>errors</span>
						</div>
					{/if}
				</div>
			</div>
		{/if}

		<!-- Footer -->
		<div class="import-footer">
			{#if step === 'upload'}
				<Button variant="ghost" onclick={handleClose}>Cancel</Button>
			{:else if step === 'preview'}
				<Button variant="ghost" onclick={() => { step = 'upload'; parseResult = null; }}>← Back</Button>
				<Button variant="ghost" onclick={handleClose}>Cancel</Button>
				<Button variant="primary" onclick={doImport} loading={importing}>
					Import {parseResult?.total_rows.toLocaleString()} rows
				</Button>
			{:else if step === 'done'}
				<Button variant="ghost" onclick={() => { reset(); }}>Import another</Button>
				<Button variant="primary" onclick={() => { onimported(); handleClose(); }}>Done</Button>
			{/if}
		</div>
	</div>
{/if}

<style>
	.import-backdrop {
		position: fixed;
		inset: 0;
		background: rgba(0,0,0,0.5);
		z-index: calc(var(--z-modal) - 1);
		backdrop-filter: blur(2px);
		animation: fade-in 150ms var(--ease-out);
	}

	.import-sheet {
		position: fixed;
		top: 0;
		right: 0;
		bottom: 0;
		width: min(560px, 100dvw);
		background: var(--surface);
		border-left: 1px solid var(--border);
		box-shadow: var(--shadow-xl);
		z-index: var(--z-modal);
		display: flex;
		flex-direction: column;
		animation: slide-in-right 280ms var(--ease-out);
		outline: none;
	}

	.import-header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: 16px 20px;
		border-bottom: 1px solid var(--border);
		flex-shrink: 0;
	}

	.import-header-left {
		display: flex;
		align-items: center;
		gap: 12px;
	}

	.import-header-icon {
		width: 36px;
		height: 36px;
		border-radius: var(--radius-md);
		background: var(--brand-subtle);
		color: var(--brand);
		display: flex;
		align-items: center;
		justify-content: center;
	}

	.import-title {
		font-size: 1rem;
		font-weight: 600;
		color: var(--text-primary);
		margin: 0;
	}

	.import-subtitle {
		font-size: 0.75rem;
		color: var(--text-muted);
		margin: 0;
	}

	.import-subtitle code { font-size: 0.6875rem; }

	.import-close {
		background: none;
		border: none;
		padding: 6px;
		cursor: pointer;
		color: var(--text-muted);
		border-radius: var(--radius-md);
		display: flex;
		transition: color 100ms ease, background 100ms ease;
	}
	.import-close:hover { color: var(--text-primary); background: var(--surface-subtle); }

	.import-body {
		flex: 1;
		overflow-y: auto;
		padding: 20px;
		display: flex;
		flex-direction: column;
		gap: 16px;
	}

	.import-body-preview { padding: 16px; }

	.import-body-center {
		align-items: center;
		justify-content: center;
		text-align: center;
		gap: 12px;
	}

	/* Drop zone */
	.drop-zone {
		border: 2px dashed var(--border);
		border-radius: var(--radius-xl);
		padding: 48px 32px;
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 10px;
		text-align: center;
		transition: border-color 150ms ease, background 150ms ease;
		cursor: default;
	}

	.drop-zone.drag-over {
		border-color: var(--brand);
		background: var(--brand-subtle);
	}

	.drop-zone-icon { color: var(--text-muted); opacity: 0.5; }
	.drag-over .drop-zone-icon { opacity: 0.8; color: var(--brand); }

	.drop-zone-label {
		font-size: 0.875rem;
		color: var(--text-secondary);
		margin: 0;
	}

	.drop-zone-browse {
		color: var(--brand);
		cursor: pointer;
		text-decoration: underline;
		text-underline-offset: 2px;
	}

	.drop-zone-hint {
		font-size: 0.6875rem;
		color: var(--text-muted);
		margin: 0;
	}

	.import-error {
		padding: 10px 14px;
		background: var(--error-subtle);
		border: 1px solid color-mix(in srgb, var(--error) 30%, transparent);
		border-radius: var(--radius-md);
		font-size: 0.8125rem;
		color: var(--error);
	}

	/* Stats */
	.import-stats {
		display: flex;
		align-items: center;
		gap: 12px;
		padding: 8px 12px;
		background: var(--surface-subtle);
		border-radius: var(--radius-md);
		border: 1px solid var(--border);
		flex-wrap: wrap;
	}

	.import-stat {
		font-size: 0.75rem;
		color: var(--text-muted);
	}
	.import-stat strong { color: var(--text-primary); }
	.import-stat.exists { color: var(--warning); }
	.import-stat.new { color: var(--success); }

	/* Mapping table */
	.mapping-section { display: flex; flex-direction: column; gap: 8px; }
	.mapping-title {
		font-size: 0.6875rem;
		font-weight: 600;
		letter-spacing: 0.06em;
		text-transform: uppercase;
		color: var(--text-muted);
		margin: 0;
	}

	.mapping-table { display: flex; flex-direction: column; gap: 1px; }

	.mapping-header {
		display: grid;
		grid-template-columns: 1fr 1fr 80px 56px;
		gap: 8px;
		padding: 4px 8px;
		font-size: 0.6875rem;
		font-weight: 600;
		color: var(--text-muted);
		letter-spacing: 0.05em;
	}

	.mapping-row {
		display: grid;
		grid-template-columns: 1fr 1fr 80px 56px;
		align-items: center;
		gap: 8px;
		padding: 5px 8px;
		border-radius: var(--radius-md);
		transition: background 100ms ease;
		font-size: 0.75rem;
	}

	.mapping-row:hover { background: var(--surface-subtle); }
	.mapping-row.skipped { opacity: 0.4; }

	.mapping-source, .mapping-target {
		font-family: var(--font-mono);
		color: var(--text-primary);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.mapping-type {
		font-family: var(--font-mono);
		color: var(--text-muted);
		font-size: 0.6875rem;
	}

	.mapping-skip-btn {
		padding: 2px 6px;
		font-size: 0.625rem;
		background: var(--surface-subtle);
		border: 1px solid var(--border);
		border-radius: var(--radius-sm);
		cursor: pointer;
		color: var(--text-muted);
		transition: background 100ms ease, color 100ms ease;
	}

	.mapping-skip-btn.active {
		background: var(--brand-subtle);
		color: var(--brand);
		border-color: color-mix(in srgb, var(--brand) 30%, transparent);
	}

	/* Strategy */
	.strategy-section { display: flex; flex-direction: column; gap: 8px; }
	.strategy-title {
		font-size: 0.6875rem;
		font-weight: 600;
		letter-spacing: 0.06em;
		text-transform: uppercase;
		color: var(--text-muted);
		margin: 0;
	}

	.strategy-options {
		display: grid;
		grid-template-columns: repeat(3, 1fr);
		gap: 8px;
	}

	.strategy-option {
		display: flex;
		flex-direction: column;
		gap: 2px;
		padding: 10px 12px;
		border: 1px solid var(--border);
		border-radius: var(--radius-md);
		cursor: pointer;
		transition: border-color 100ms ease, background 100ms ease;
	}

	.strategy-option.active {
		border-color: var(--brand);
		background: var(--brand-subtle);
	}

	.strategy-label {
		font-size: 0.8125rem;
		font-weight: 500;
		color: var(--text-primary);
	}

	.strategy-desc {
		font-size: 0.6875rem;
		color: var(--text-muted);
		line-height: 1.3;
	}

	/* Warnings */
	.import-warnings { display: flex; flex-direction: column; gap: 4px; }
	.import-warning {
		padding: 7px 12px;
		background: var(--warning-subtle);
		border: 1px solid color-mix(in srgb, var(--warning) 25%, transparent);
		border-radius: var(--radius-md);
		font-size: 0.75rem;
		color: var(--warning);
	}

	/* Sample table */
	.sample-section { display: flex; flex-direction: column; gap: 8px; }
	.sample-scroll { overflow-x: auto; border: 1px solid var(--border); border-radius: var(--radius-md); }

	.sample-table {
		border-collapse: collapse;
		width: 100%;
		font-size: 0.75rem;
	}

	.sample-table th {
		padding: 6px 10px;
		background: var(--surface-subtle);
		border-bottom: 1px solid var(--border);
		text-align: left;
		font-weight: 500;
		color: var(--text-muted);
		font-size: 0.6875rem;
		white-space: nowrap;
	}

	.sample-table td {
		padding: 5px 10px;
		border-bottom: 1px solid var(--border);
		color: var(--text-primary);
		font-family: var(--font-mono);
		font-size: 0.6875rem;
		white-space: nowrap;
		max-width: 150px;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.sample-table tr:last-child td { border-bottom: none; }

	/* Progress */
	.import-progress-icon { color: var(--brand); }
	.import-progress-label { font-size: 0.875rem; font-weight: 500; color: var(--text-primary); margin: 0; }
	.import-progress-sub { font-size: 0.75rem; color: var(--text-muted); margin: 0; }

	/* Done */
	.import-done-icon {
		width: 56px; height: 56px;
		border-radius: 50%;
		background: var(--success-subtle);
		color: var(--success);
		display: flex; align-items: center; justify-content: center;
	}

	.import-done-title { font-size: 1rem; font-weight: 600; color: var(--text-primary); margin: 0; }

	.import-done-stats {
		display: flex; gap: 24px;
		padding: 16px 24px;
		background: var(--surface-subtle);
		border: 1px solid var(--border);
		border-radius: var(--radius-lg);
	}

	.import-done-stat { display: flex; flex-direction: column; align-items: center; gap: 2px; }

	.import-done-num {
		font-size: 1.375rem;
		font-weight: 700;
		font-family: var(--font-mono);
		line-height: 1;
	}

	.import-done-num.success { color: var(--success); }
	.import-done-num.brand   { color: var(--brand); }
	.import-done-num.muted   { color: var(--text-muted); }
	.import-done-num.error   { color: var(--error); }

	.import-done-stat span:last-child { font-size: 0.6875rem; color: var(--text-muted); }

	/* Footer */
	.import-footer {
		display: flex;
		align-items: center;
		justify-content: flex-end;
		gap: 8px;
		padding: 14px 20px;
		border-top: 1px solid var(--border);
		flex-shrink: 0;
		background: var(--surface);
	}
</style>
