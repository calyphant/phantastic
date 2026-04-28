<!-- src/lib/components/diff/DiffSourceSelector.svelte -->
<script lang="ts">
	import type { Connection } from '$lib/api/connections';

	export type DiffSource =
		| { type: 'connection'; connectionId: string }
		| { type: 'sql'; sql: string }
		| { type: 'calyph'; file: File };

	interface Props {
		connections: Connection[];
		currentConnectionId: string;
		onselect: (source: DiffSource) => void;
	}

	let { connections, currentConnectionId, onselect }: Props = $props();

	type SourceType = 'connection' | 'sql' | 'calyph';
	let activeType  = $state<SourceType>('connection');
	let connId      = $state('');
	let sqlText     = $state('');
	let file        = $state<File | null>(null);
	let dragOver    = $state(false);

	const otherConns = $derived(connections.filter(c => c.id !== currentConnectionId));

	$effect(() => {
		if (connections.length > 0 && !connId) {
			connId = connections.find(c => c.id !== currentConnectionId)?.id ?? '';
		}
	});

	function handleFileInput(e: Event) {
		const f = (e.target as HTMLInputElement).files?.[0];
		if (f) file = f;
	}

	function handleDrop(e: DragEvent) {
		e.preventDefault();
		dragOver = false;
		const f = e.dataTransfer?.files[0];
		if (f && (f.name.endsWith('.calyph') || f.name.endsWith('.calyph.gz'))) {
			file = f;
		}
	}

	function handleCompare() {
		if (activeType === 'connection' && connId) {
			onselect({ type: 'connection', connectionId: connId });
		} else if (activeType === 'sql' && sqlText.trim()) {
			onselect({ type: 'sql', sql: sqlText.trim() });
		} else if (activeType === 'calyph' && file) {
			onselect({ type: 'calyph', file });
		}
	}

	const canCompare = $derived(
		(activeType === 'connection' && !!connId) ||
		(activeType === 'sql' && sqlText.trim().length > 0) ||
		(activeType === 'calyph' && !!file)
	);
</script>

<div class="dss">
	<div class="dss-header">
		<span class="dss-title">Compare against</span>
	</div>

	<!-- Source type tabs -->
	<div class="dss-type-tabs" role="tablist">
		{#each ([
			['connection', 'Live connection'],
			['sql',        'SQL schema'],
			['calyph',     '.calyph backup'],
		] as const) as [type, label] (type)}
			<button
				class="dss-tab"
				class:active={activeType === type}
				role="tab"
				aria-selected={activeType === type}
				onclick={() => (activeType = type)}
			>
				{label}
			</button>
		{/each}
	</div>

	<!-- Source inputs -->
	<div class="dss-body">
		{#if activeType === 'connection'}
			{#if otherConns.length === 0}
				<p class="dss-no-conns">No other connections available. Add a second connection to compare schemas.</p>
			{:else}
				<div class="dss-field">
					<label class="label" for="dss-conn-select">Target connection</label>
					<select id="dss-conn-select" class="input" bind:value={connId}>
						{#each otherConns as c (c.id)}
							<option value={c.id}>{c.name} — {c.host}/{c.database}</option>
						{/each}
					</select>
				</div>
			{/if}

		{:else if activeType === 'sql'}
			<div class="dss-field">
				<label class="label" for="dss-sql">Schema SQL</label>
				<textarea
					id="dss-sql"
					class="dss-sql-textarea"
					placeholder="-- Paste CREATE TABLE statements here&#10;CREATE TABLE users (&#10;  id BIGSERIAL PRIMARY KEY,&#10;  email TEXT NOT NULL&#10;);"
					bind:value={sqlText}
					rows={10}
					spellcheck="false"
				></textarea>
			</div>

		{:else}
			<div
				class="dss-drop-zone"
				class:drag-over={dragOver}
				ondragover={(e) => { e.preventDefault(); dragOver = true; }}
				ondragleave={() => (dragOver = false)}
				ondrop={handleDrop}
				role="presentation"
			>
				{#if file}
					<div class="dss-file-selected">
						<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24"
							fill="none" stroke="currentColor" stroke-width="1.8"
							stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
							<path d="M13 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/>
							<polyline points="13 2 13 9 20 9"/>
						</svg>
						<div>
							<span class="dss-file-name">{file.name}</span>
							<span class="dss-file-size">{(file.size / 1024).toFixed(1)} KB</span>
						</div>
						<button class="dss-file-clear" onclick={() => (file = null)} aria-label="Remove file">✕</button>
					</div>
				{:else}
					<svg class="dss-drop-icon" xmlns="http://www.w3.org/2000/svg" width="28" height="28"
						viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"
						stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
						<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
						<polyline points="17 8 12 3 7 8"/>
						<line x1="12" y1="3" x2="12" y2="15"/>
					</svg>
					<p class="dss-drop-label">Drop a <code>.calyph</code> or <code>.calyph.gz</code> file here</p>
					<label class="dss-browse-btn">
						Browse file
						<input type="file" accept=".calyph,.gz" class="sr-only" onchange={handleFileInput} />
					</label>
				{/if}
			</div>
		{/if}
	</div>

	<div class="dss-footer">
		<button
			class="dss-compare-btn"
			onclick={handleCompare}
			disabled={!canCompare}
		>
			<svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24"
				fill="none" stroke="currentColor" stroke-width="2.5"
				stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
				<line x1="18" y1="20" x2="18" y2="10"/>
				<line x1="12" y1="20" x2="12" y2="4"/>
				<line x1="6" y1="20" x2="6" y2="14"/>
			</svg>
			Compare schemas
		</button>
	</div>
</div>

<style>
	.dss {
		display: flex;
		flex-direction: column;
		background: var(--surface);
		border: 1px solid var(--border);
		border-radius: var(--radius-lg);
		overflow: hidden;
	}

	.dss-header {
		padding: 12px 16px 0;
		flex-shrink: 0;
	}

	.dss-title {
		font-size: 0.8125rem;
		font-weight: 600;
		color: var(--text-secondary);
	}

	.dss-type-tabs {
		display: flex;
		border-bottom: 1px solid var(--border);
		margin-top: 10px;
	}

	.dss-tab {
		flex: 1;
		padding: 8px 12px;
		background: none;
		border: none;
		border-bottom: 2px solid transparent;
		cursor: pointer;
		font-size: 0.75rem;
		font-weight: 500;
		color: var(--text-muted);
		transition: color 100ms, border-color 100ms;
		margin-bottom: -1px;
		text-align: center;
	}

	.dss-tab:hover { color: var(--text-primary); }
	.dss-tab.active { color: var(--brand); border-color: var(--brand); }

	.dss-body { padding: 14px 16px; }

	.dss-field { display: flex; flex-direction: column; gap: 6px; }

	.dss-no-conns {
		font-size: 0.8125rem;
		color: var(--text-muted);
		padding: 8px 0;
		margin: 0;
		line-height: 1.5;
	}

	.dss-sql-textarea {
		width: 100%;
		padding: 10px 12px;
		font-family: var(--font-mono);
		font-size: 0.75rem;
		color: var(--text-primary);
		background: var(--surface-subtle);
		border: 1px solid var(--border);
		border-radius: var(--radius-md);
		outline: none;
		resize: vertical;
		line-height: 1.7;
		tab-size: 2;
		transition: border-color 120ms;
	}
	.dss-sql-textarea::placeholder { color: var(--text-muted); }
	.dss-sql-textarea:focus { border-color: var(--brand); box-shadow: 0 0 0 3px var(--focus-ring); }

	.dss-drop-zone {
		border: 2px dashed var(--border);
		border-radius: var(--radius-lg);
		padding: 28px 20px;
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 8px;
		text-align: center;
		transition: border-color 120ms, background 120ms;
		cursor: default;
	}

	.dss-drop-zone.drag-over {
		border-color: var(--brand);
		background: var(--brand-subtle);
	}

	.dss-drop-icon { color: var(--text-muted); opacity: 0.5; }
	.drag-over .dss-drop-icon { opacity: 0.8; color: var(--brand); }

	.dss-drop-label {
		font-size: 0.8125rem;
		color: var(--text-secondary);
		margin: 0;
	}

	.dss-drop-label code {
		font-family: var(--font-mono);
		font-size: 0.75rem;
		background: none;
		border: none;
		padding: 0;
		font-weight: 600;
		color: var(--text-primary);
	}

	.dss-browse-btn {
		display: inline-flex;
		align-items: center;
		padding: 5px 14px;
		background: var(--surface);
		border: 1px solid var(--border);
		border-radius: var(--radius-md);
		font-size: 0.75rem;
		font-weight: 500;
		color: var(--text-secondary);
		cursor: pointer;
		transition: background 100ms, color 100ms;
	}
	.dss-browse-btn:hover { background: var(--surface-subtle); color: var(--text-primary); }

	.dss-file-selected {
		display: flex;
		align-items: center;
		gap: 10px;
		padding: 10px 12px;
		background: var(--success-subtle);
		border: 1px solid color-mix(in srgb, var(--success) 30%, transparent);
		border-radius: var(--radius-md);
		width: 100%;
		color: var(--success);
	}

	.dss-file-name {
		font-size: 0.8125rem;
		font-family: var(--font-mono);
		font-weight: 500;
		color: var(--text-primary);
		display: block;
	}

	.dss-file-size {
		font-size: 0.6875rem;
		color: var(--text-muted);
		display: block;
	}

	.dss-file-clear {
		margin-left: auto;
		background: none;
		border: none;
		cursor: pointer;
		color: var(--text-muted);
		font-size: 0.75rem;
		padding: 2px 5px;
		border-radius: var(--radius-xs);
		transition: color 80ms;
	}
	.dss-file-clear:hover { color: var(--error); }

	.dss-footer {
		padding: 10px 16px;
		border-top: 1px solid var(--border);
		background: var(--surface-subtle);
	}

	.dss-compare-btn {
		display: flex;
		align-items: center;
		gap: 7px;
		width: 100%;
		padding: 8px 14px;
		background: var(--brand);
		color: white;
		border: none;
		border-radius: var(--radius-md);
		cursor: pointer;
		font-size: 0.8125rem;
		font-weight: 600;
		justify-content: center;
		transition: background 100ms;
	}
	.dss-compare-btn:hover:not(:disabled) { background: var(--brand-hover); }
	.dss-compare-btn:disabled { opacity: 0.45; cursor: not-allowed; }
</style>
