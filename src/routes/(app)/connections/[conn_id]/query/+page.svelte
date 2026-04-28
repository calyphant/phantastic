<!-- src/routes/(app)/connections/[conn_id]/query/+page.svelte -->
<script lang="ts">
	import { onMount, onDestroy } from 'svelte';
	import { page } from '$app/stores';
	import {
		executeQuery,
		streamQuery,
		cancelQuery,
		explainQuery,
		type QueryResult,
		type ExplainResponse,
	} from '$lib/api/query';
	import { workspace } from '$lib/stores/workspace.svelte';
	import { toasts } from '$lib/stores/toasts.svelte';
	import { keyboard } from '$lib/utils/keyboard';
	import { isDestructive } from '$lib/utils/sql';

	import QueryEditor      from '$lib/components/query-editor/QueryEditor.svelte';
	import QueryToolbar     from '$lib/components/query-editor/QueryToolbar.svelte';
	import QueryResultTable from '$lib/components/query-editor/QueryResultTable.svelte';
	import ExplainPlanView  from '$lib/components/query-editor/ExplainPlanView.svelte';
	import QueryHistoryPanel from '$lib/components/query-editor/QueryHistoryPanel.svelte';
	import SavedQueriesPanel from '$lib/components/query-editor/SavedQueriesPanel.svelte';
	import AiAssistantPanel from '$lib/components/ai/AiAssistantPanel.svelte';
	import EmptyState       from '$lib/components/ui/EmptyState.svelte';
	import LoadQueryDialog from '$lib/components/query-editor/LoadQueryDialog.svelte';

	const connId = $derived($page.params.conn_id ?? '');

	// ── Editor state ──────────────────────────────────────────────────
	let sql       = $state('');
	let editorRef = $state<{ focus: () => void; getSelection: () => string } | null>(null);
	let pendingLoadSql = $state('');
	
	let execMethod = $state<'stream' | 'execute'>('stream');

	// ── Query execution ───────────────────────────────────────────────
	type ResultMode = 'table' | 'explain' | 'error' | 'empty';

	let running       = $state(false);
	let streaming     = $state(false);
	let result        = $state<QueryResult | null>(null);
	let explainResult = $state<ExplainResponse | null>(null);
	let resultMode    = $state<ResultMode>('empty');
	let queryError    = $state('');
	let streamPid     = $state<number | null>(null);
	let streamAbort   = $state<AbortController | null>(null);
	let streamRows    = $state<Record<string, unknown>[]>([]);
	let streamCols    = $state<string[]>([]);
	let streamCount   = $state(0);

	// ── Panels ────────────────────────────────────────────────────────
	let showHistory = $state(false);
	let showSaved   = $state(false);
	let showAi      = $state(false);

	// ── Resizable split ──────────────────────────────────────────────
	let editorHeightPct = $state(45);
	let isResizing      = $state(false);
	let resizeStartY    = 0;
	let resizeStartPct  = 0;
	let containerEl     = $state<HTMLDivElement | null>(null);

	function startResize(e: MouseEvent) {
		isResizing     = true;
		resizeStartY   = e.clientY;
		resizeStartPct = editorHeightPct;
		e.preventDefault();
	}

	function onMouseMove(e: MouseEvent) {
		if (!isResizing || !containerEl) return;
		const h        = containerEl.getBoundingClientRect().height;
		const delta    = e.clientY - resizeStartY;
		const deltaPct = (delta / h) * 100;
		editorHeightPct = Math.max(15, Math.min(85, resizeStartPct + deltaPct));
	}

	function onMouseUp() { isResizing = false; }

	// ── URL: ?sql= pre-load ───────────────────────────────────────────
	onMount(() => {
		const urlSql = $page.url.searchParams.get('sql');
		if (urlSql) sql = decodeURIComponent(urlSql);

		const unsub = keyboard.register('mod+enter', () => {
			handleRun();
			return true;
		}, { priority: 5 });

		return unsub;
	});

	onDestroy(() => {
		streamAbort?.abort();
	});

	// ── Run query ─────────────────────────────────────────────────────
	function getSqlToRun(): string {
		const selection = editorRef?.getSelection?.() ?? '';
		return selection.trim() || sql.trim();
	}

	async function handleRun() {
		const target = getSqlToRun();
		if (!target) return;

		if (isDestructive(target)) {
			toasts.warning('Destructive query detected', { description: 'Running DROP / TRUNCATE / DELETE.' });
		}

		const isSelect = target.trim().toUpperCase().startsWith('SELECT');
		const useStream = execMethod === 'stream' && isSelect;

		running    = true;
		resultMode = 'empty';
		queryError = '';
		result     = null;
		explainResult = null;

		try {
			if (useStream) {
				await runStreaming(target);
			} else {
				await runDirect(target);
			}
		} finally {
			running   = false;
			streaming = false;
		}
	}

	async function runDirect(target: string) {
		try {
			const res = await executeQuery(connId, { sql: target, max_rows: 1000 });
			if (res.error) {
				queryError = res.error;
				resultMode = 'error';
			} else {
				result     = res;
				resultMode = 'table';
			}
		} catch (err: unknown) {
			queryError = err instanceof Error ? err.message : 'Query failed';
			resultMode = 'error';
		}
	}

	async function runStreaming(target: string) {
		streaming    = true;
		streamRows   = [];
		streamCols   = [];
		streamCount  = 0;
		streamPid    = null;

		const abort = new AbortController();
		streamAbort = abort;

		try {
			for await (const event of streamQuery(connId, { sql: target }, abort.signal)) {
				if (event.type === 'meta') {
					streamPid = event.pid;
				} else if (event.type === 'chunk') {
					if (streamCols.length === 0) streamCols = event.columns;
					streamRows = [...streamRows, ...event.rows];
					streamCount += event.count;
				} else if (event.type === 'done') {
					result = {
						columns: streamCols,
						rows:    streamRows,
						row_count: streamCount,
						truncated: false,
						duration_ms: 0,
						error: null,
					};
					resultMode = 'table';
					break;
				} else if (event.type === 'error') {
					queryError = event.error;
					resultMode = 'error';
					break;
				}
			}
		} catch (err: unknown) {
			if (!(err instanceof Error) || err.name !== 'AbortError') {
				queryError = err instanceof Error ? err.message : 'Stream failed';
				resultMode = 'error';
			}
		} finally {
			streamAbort = null;
			streamPid   = null;
		}
	}

	async function handleStop() {
		if (streamAbort) {
			streamAbort.abort();
		}
		if (streamPid) {
			try {
				await cancelQuery(connId, { pid: streamPid });
			} catch { /* silent */ }
		}
		running   = false;
		streaming = false;
	}

	async function handleExplain() {
		const target = getSqlToRun();
		if (!target) return;

		running = true;
		result  = null;
		explainResult = null;
		queryError    = '';

		try {
			explainResult = await explainQuery(connId, { sql: target, analyze: true, buffers: true });
			resultMode    = 'explain';
		} catch (err: unknown) {
			queryError = err instanceof Error ? err.message : 'Explain failed';
			resultMode = 'error';
		} finally {
			running = false;
		}
	}

	// ── Panel toggles ─────────────────────────────────────────────────
	function toggleHistory() {
		showHistory = !showHistory;
		if (showHistory) showSaved = false;
	}

	function toggleSaved() {
		showSaved = !showSaved;
		if (showSaved) showHistory = false;
	}

	function handleSelectSql(newSql: string) {
		if (sql.trim() === '') {
			sql = newSql;
			showSaved = false;
			showHistory = false;
			showAi = false;
		} else {
			pendingLoadSql = newSql;
		}
	}

	// ── Derived ───────────────────────────────────────────────────────
	const canRun = $derived(sql.trim().length > 0 && !running);
	const conn   = $derived(workspace.connection);

	const schemaContext = $derived((): string | undefined => {
		const tables = workspace.tables;
		if (!tables.length) return undefined;
		return tables.slice(0, 20).map(t =>
			`${t.name}(${t.columns.slice(0, 8).map(c => `${c.name} ${c.data_type}`).join(', ')})`
		).join('\n');
	});

	const displayResult = $derived((): QueryResult | null => {
		if (result) return result;
		if (streaming && streamCols.length > 0) {
			return {
				columns: streamCols,
				rows: streamRows,
				row_count: streamCount,
				truncated: true,
				duration_ms: 0,
				error: null,
			};
		}
		return null;
	});
</script>

<svelte:head>
	<title>Query — {conn?.name ?? 'Connection'} — Calyphant</title>
</svelte:head>

<svelte:window onmousemove={onMouseMove} onmouseup={onMouseUp} />

<div class="query-page" class:no-select={isResizing}>
	<!-- ── Toolbar ── -->
	<QueryToolbar
		{running}
		{streaming}
		{canRun}
		bind:execMethod
		showHistory={showHistory}
		showSaved={showSaved}
		showAi={showAi}
		rowCount={result?.row_count ?? (streaming ? streamCount : null)}
		durationMs={result?.duration_ms ?? null}
		onrun={handleRun}
		onstop={handleStop}
		onexplain={handleExplain}
		onsave={() => (showSaved = true)}
		ontogglehistory={toggleHistory}
		ontogglesaved={toggleSaved}
		ontoggleai={() => (showAi = !showAi)}
	/>

	<!-- ── Main body ── -->
	<div class="query-body" bind:this={containerEl}>

		<div class="query-split">

			<!-- Editor pane -->
			<div class="query-editor-pane" style="height: {editorHeightPct}%;">
				<QueryEditor
					bind:value={sql}
					bind:this={editorRef}
					schema={workspace.schema.snapshot}
					onrun={handleRun}
				/>
			</div>

			<!-- Resize handle — use <button> to satisfy a11y (interactive + focusable) -->
			<button
				class="query-resize-handle"
				onmousedown={startResize}
				aria-label="Resize editor and results"
				title="Drag to resize"
				type="button"
			>
				<span class="qrh-dots" aria-hidden="true">···</span>
			</button>

			<!-- Result pane -->
			<div class="query-result-pane" style="height: {100 - editorHeightPct}%;">
				{#if resultMode === 'empty' && !streaming}
					<div class="query-empty">
						<EmptyState
							title="Run a query"
							description="Write SQL above and press ⌘↵ to execute."
						>
							{#snippet icon()}
								<svg xmlns="http://www.w3.org/2000/svg" width="36" height="36" viewBox="0 0 24 24"
									fill="none" stroke="currentColor" stroke-width="1.5"
									stroke-linecap="round" stroke-linejoin="round">
									<polyline points="4 17 10 11 4 5"/><line x1="12" y1="19" x2="20" y2="19"/>
								</svg>
							{/snippet}
						</EmptyState>
					</div>

				{:else if resultMode === 'error'}
					<div class="query-error-panel">
						<div class="qep-header">
							<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24"
								fill="none" stroke="currentColor" stroke-width="2"
								stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
								<circle cx="12" cy="12" r="10"/>
								<line x1="12" y1="8" x2="12" y2="12"/>
								<line x1="12" y1="16" x2="12.01" y2="16"/>
							</svg>
							<span>Query error</span>
						</div>
						<pre class="qep-message">{queryError}</pre>
					</div>

				{:else if resultMode === 'explain' && explainResult}
					<ExplainPlanView result={explainResult} />

				{:else if displayResult()}
					<QueryResultTable
						result={displayResult()!}
					/>
					{#if streaming}
						<div class="query-streaming-indicator">
							<svg class="animate-spin" xmlns="http://www.w3.org/2000/svg" width="12" height="12"
								viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3"
								stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
								<path d="M21 12a9 9 0 1 1-6.219-8.56"/>
							</svg>
							Streaming… {streamCount.toLocaleString()} rows so far
						</div>
					{/if}
				{/if}
			</div>
		</div>

		<!-- Side panels -->
		{#if showHistory}
			<div class="query-side-panel">
				<QueryHistoryPanel
					connectionId={connId}
					onselect={(s) => handleSelectSql(s)}
				/>
			</div>
		{:else if showSaved}
			<div class="query-side-panel">
				<SavedQueriesPanel
					connectionId={connId}
					currentSql={sql}
					onselect={(s) => handleSelectSql(s)}
				/>
			</div>
		{:else if showAi}
			<div class="query-side-panel query-ai-panel">
				<AiAssistantPanel
					connectionId={connId}
					schemaContext={schemaContext()}
					onSqlGenerated={(s) => handleSelectSql(s)}
					onclose={() => (showAi = false)}
				/>
			</div>
		{/if}
	</div>
</div>

<LoadQueryDialog
	open={pendingLoadSql !== ''}
	onreplace={() => {
		sql = pendingLoadSql;
		pendingLoadSql = '';
		showSaved = false;
		showHistory = false;
		showAi = false;
	}}
	onappend={() => {
		sql = sql.trimEnd() + '\n\n' + pendingLoadSql;
		pendingLoadSql = '';
		showSaved = false;
		showHistory = false;
		showAi = false;
	}}
	oncancel={() => (pendingLoadSql = '')}
/>

<style>
	.query-page {
		display: flex;
		flex-direction: column;
		height: 100%;
		overflow: hidden;
		background: var(--bg);
	}

	.query-page.no-select {
		user-select: none;
		-webkit-user-select: none;
	}

	.query-body {
		flex: 1;
		display: flex;
		min-height: 0;
		overflow: hidden;
	}

	.query-split {
		flex: 1;
		display: flex;
		flex-direction: column;
		min-width: 0;
		overflow: hidden;
	}

	.query-editor-pane {
		overflow: hidden;
		background: var(--surface);
		border-bottom: none;
		flex-shrink: 0;
	}

	/* Resize handle — now a <button>, reset browser defaults */
	.query-resize-handle {
		all: unset;
		box-sizing: border-box;
		height: 8px;
		background: var(--surface-subtle);
		border-top: 1px solid var(--border);
		border-bottom: 1px solid var(--border);
		cursor: row-resize;
		display: flex;
		align-items: center;
		justify-content: center;
		flex-shrink: 0;
		transition: background 100ms ease;
		user-select: none;
		width: 100%;
	}

	.query-resize-handle:hover { background: var(--brand-subtle); }

	.qrh-dots {
		font-size: 0.625rem;
		letter-spacing: 2px;
		color: var(--text-muted);
		pointer-events: none;
	}

	.query-result-pane {
		flex: 1;
		overflow: hidden;
		display: flex;
		flex-direction: column;
		background: var(--bg);
		min-height: 0;
	}

	.query-side-panel {
		width: 280px;
		flex-shrink: 0;
		height: 100%;
		overflow: hidden;
		border-left: 1px solid var(--border);
		animation: slide-in-right 200ms var(--ease-out);
	}

	.query-ai-panel {
		width: 300px;
	}

	.query-empty {
		display: flex;
		align-items: center;
		justify-content: center;
		height: 100%;
		opacity: 0.7;
	}

	.query-error-panel {
		display: flex;
		flex-direction: column;
		gap: 0;
		height: 100%;
	}

	.qep-header {
		display: flex;
		align-items: center;
		gap: 8px;
		padding: 8px 14px;
		background: var(--error-subtle);
		border-bottom: 1px solid color-mix(in srgb, var(--error) 25%, transparent);
		font-size: 0.75rem;
		font-weight: 600;
		color: var(--error);
		flex-shrink: 0;
	}

	.qep-message {
		font-family: var(--font-mono);
		font-size: 0.8125rem;
		color: var(--error);
		padding: 16px 20px;
		margin: 0;
		white-space: pre-wrap;
		word-break: break-all;
		overflow-y: auto;
		flex: 1;
		background: color-mix(in srgb, var(--error) 3%, var(--surface));
	}

	.query-streaming-indicator {
		display: flex;
		align-items: center;
		gap: 6px;
		padding: 4px 12px;
		font-size: 0.6875rem;
		color: var(--text-muted);
		border-top: 1px solid var(--border);
		background: var(--surface-subtle);
		flex-shrink: 0;
	}

	@media (max-width: 768px) {
		.query-side-panel {
			position: fixed;
			top: 0;
			right: 0;
			bottom: 0;
			z-index: var(--z-overlay);
			box-shadow: var(--shadow-xl);
			width: min(300px, 90dvw) !important;
		}
	}
</style>