<!-- src/lib/components/query-editor/QueryToolbar.svelte -->
<script lang="ts">
	import { formatShortcut } from '$lib/utils/keyboard';
	import Badge from '$lib/components/ui/Badge.svelte';


	interface Props {
		running?: boolean;
		streaming?: boolean;
		canRun?: boolean;
		hasSelection?: boolean;
		hasHistory?: boolean;
		hasSaved?: boolean;
		showHistory?: boolean;
		showSaved?: boolean;
		showAi?: boolean;
		rowCount?: number | null;
		durationMs?: number | null;
		onrun: () => void;
		onstop?: () => void;
		onexplain?: () => void;
		onsave?: () => void;
		execMethod?: 'stream' | 'execute';
		ontogglehistory?: () => void;
		ontogglesaved?: () => void;
		ontoggleai?: () => void;
		onformat?: () => void;
	}

	let {
		running      = false,
		streaming    = false,
		canRun       = true,
		hasSelection = false,
		hasHistory   = false,
		hasSaved     = false,
		showHistory  = false,
		showSaved    = false,
		showAi       = false,
		rowCount     = null,
		durationMs   = null,
		onrun,
		onstop,
		onexplain,
		onsave,
		execMethod = $bindable('stream'),
		ontogglehistory,
		ontogglesaved,
		ontoggleai,
		onformat,
	}: Props = $props();

	const runShortcut = formatShortcut('mod+enter');
	const isActive    = $derived(running || streaming);
</script>

<div class="query-toolbar" role="toolbar" aria-label="Query editor actions">
	<!-- Left: run controls -->
	<div class="qt-left">
		{#if isActive}
			<button
				class="qt-btn qt-btn-stop"
				onclick={onstop}
				aria-label="Stop query"
				title="Stop"
			>
				<svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24"
					fill="currentColor" stroke="none" aria-hidden="true">
					<rect x="4" y="4" width="16" height="16" rx="2"/>
				</svg>
				Stop
			</button>
		{:else}
			<button
				class="qt-btn qt-btn-run"
				onclick={onrun}
				disabled={!canRun}
				aria-label="Run query ({runShortcut})"
				title="Run ({runShortcut})"
			>
				<svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24"
					fill="none" stroke="currentColor" stroke-width="2.5"
					stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
					<polyline points="5 3 19 12 5 21 5 3"/>
				</svg>
				{hasSelection ? 'Run selection' : 'Run'}
				<kbd class="qt-shortcut">{runShortcut}</kbd>
			</button>
		{/if}

		<div class="qt-method-selector">
			<select bind:value={execMethod} class="qt-select" aria-label="Execution method">
				<option value="stream">Stream (Default)</option>
				<option value="execute">Execute All</option>
			</select>
			<button type="button" class="qt-info-wrap" aria-label="Query execution info">
				<svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24"
					fill="none" stroke="currentColor" stroke-width="2"
					stroke-linecap="round" stroke-linejoin="round" class="qt-info-icon" aria-hidden="true">
					<circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/>
				</svg>
				<div class="qt-info-popover">
					<strong>Stream (Default):</strong> Best for most queries. Shows partial results immediately while running. Handles large datasets smoothly.<br><br>
					<strong>Execute All:</strong> Best for INSERT/UPDATE/DELETE or small exact-count queries. Waits for the entire query to finish before showing anything.
				</div>
			</button>
		</div>

		{#if onexplain}
			<button
				class="qt-btn"
				onclick={onexplain}
				disabled={isActive || !canRun}
				aria-label="Explain query"
				title="EXPLAIN ANALYZE"
			>
				<svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24"
					fill="none" stroke="currentColor" stroke-width="2"
					stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
					<circle cx="12" cy="12" r="10"/>
					<line x1="12" y1="8" x2="12" y2="12"/>
					<line x1="12" y1="16" x2="12.01" y2="16"/>
				</svg>
				Explain
			</button>
		{/if}
	</div>

	<!-- Center: result meta -->
	<div class="qt-center">
		{#if isActive}
			<span class="qt-running">
				<svg class="animate-spin" xmlns="http://www.w3.org/2000/svg" width="12" height="12"
					viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3"
					stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
					<path d="M21 12a9 9 0 1 1-6.219-8.56"/>
				</svg>
				{streaming ? 'Streaming…' : 'Running…'}
			</span>
		{:else if rowCount !== null}
			<Badge variant="success">
				<svg xmlns="http://www.w3.org/2000/svg" width="11" height="11" viewBox="0 0 24 24"
					fill="none" stroke="currentColor" stroke-width="2"
					stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
					<polyline points="20 6 9 17 4 12"/>
				</svg>
				<strong>{rowCount.toLocaleString()}</strong> row{rowCount !== 1 ? 's' : ''}
				{#if durationMs !== null}
					<span class="qt-duration">in {durationMs < 1000 ? `${durationMs}ms` : `${(durationMs/1000).toFixed(2)}s`}</span>
				{/if}
			</Badge>
		{/if}
	</div>

	<!-- Right: secondary actions -->
	<div class="qt-right">
		{#if onformat}
			<button class="qt-btn qt-btn-icon" onclick={onformat} title="Format SQL" aria-label="Format SQL">
				<svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24"
					fill="none" stroke="currentColor" stroke-width="2"
					stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
					<line x1="3" y1="6" x2="21" y2="6"/>
					<line x1="3" y1="12" x2="15" y2="12"/>
					<line x1="3" y1="18" x2="12" y2="18"/>
				</svg>
			</button>
		{/if}

		{#if onsave}
			<button class="qt-btn" onclick={onsave} title="Save query" aria-label="Save query">
				<svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24"
					fill="none" stroke="currentColor" stroke-width="2"
					stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
					<path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/>
					<polyline points="17 21 17 13 7 13 7 21"/>
					<polyline points="7 3 7 8 15 8"/>
				</svg>
				Save
			</button>
		{/if}

		<div class="qt-sep"></div>

		{#if ontogglehistory}
			<button
				class="qt-btn"
				class:active={showHistory}
				onclick={ontogglehistory}
				aria-pressed={showHistory}
				title="Query history"
			>
				<svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24"
					fill="none" stroke="currentColor" stroke-width="2"
					stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
					<circle cx="12" cy="12" r="10"/>
					<polyline points="12 6 12 12 16 14"/>
				</svg>
				History
				{#if hasHistory}
					<span class="qt-dot"></span>
				{/if}
			</button>
		{/if}

		{#if ontogglesaved}
			<button
				class="qt-btn"
				class:active={showSaved}
				onclick={ontogglesaved}
				aria-pressed={showSaved}
				title="Saved queries"
			>
				<svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24"
					fill="none" stroke="currentColor" stroke-width="2"
					stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
					<path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/>
				</svg>
				Saved
				{#if hasSaved}
					<span class="qt-dot"></span>
				{/if}
			</button>
		{/if}

		{#if ontoggleai}
			<button
				class="qt-btn qt-btn-ai"
				class:active={showAi}
				onclick={ontoggleai}
				aria-pressed={showAi}
				title="AI Assistant"
			>
				<span aria-hidden="true">✦</span>
				AI
			</button>
		{/if}
	</div>
</div>

<style>
	.query-toolbar {
		display: flex;
		align-items: center;
		gap: 6px;
		padding: 7px 12px;
		background: var(--surface);
		border-bottom: 1px solid var(--border);
		flex-shrink: 0;
		min-height: 44px;
	}

	.qt-left, .qt-right {
		display: flex;
		align-items: center;
		gap: 4px;
	}

	.qt-center {
		flex: 1;
		display: flex;
		justify-content: center;
	}

	.qt-btn {
		display: inline-flex;
		align-items: center;
		gap: 5px;
		padding: 5px 10px;
		height: 30px;
		background: none;
		border: 1px solid transparent;
		border-radius: var(--radius-md);
		cursor: pointer;
		font-size: 0.75rem;
		font-weight: 500;
		color: var(--text-secondary);
		white-space: nowrap;
		transition: background 100ms ease, color 100ms ease, border-color 100ms ease;
	}

	.qt-btn:hover:not(:disabled) {
		background: var(--surface-subtle);
		color: var(--text-primary);
		border-color: var(--border);
	}

	.qt-btn:disabled { opacity: 0.4; cursor: not-allowed; }

	.qt-btn.active {
		background: var(--brand-subtle);
		color: var(--brand);
		border-color: color-mix(in srgb, var(--brand) 30%, transparent);
	}

	.qt-btn-run {
		background: var(--brand);
		color: white;
		border-color: var(--brand);
		font-weight: 600;
	}

	.qt-btn-run:hover:not(:disabled) {
		background: var(--brand-hover);
		border-color: var(--brand-hover);
		color: white;
	}

	.qt-btn-stop {
		background: var(--error-subtle);
		color: var(--error);
		border-color: color-mix(in srgb, var(--error) 30%, transparent);
		font-weight: 600;
	}

	.qt-btn-stop:hover {
		background: var(--error);
		color: white;
	}

	.qt-btn-icon {
		padding: 5px 7px;
	}

	.qt-btn-ai {
		color: var(--pulse);
	}

	.qt-btn-ai.active {
		background: var(--pulse-subtle);
		color: var(--pulse);
		border-color: color-mix(in srgb, var(--pulse) 30%, transparent);
	}

	.qt-shortcut {
		font-family: var(--font-mono);
		font-size: 0.5625rem;
		color: rgba(255,255,255,0.7);
		background: rgba(0,0,0,0.15);
		border-radius: var(--radius-xs);
		padding: 1px 4px;
	}

	.qt-running {
		display: flex;
		align-items: center;
		gap: 6px;
		font-size: 0.75rem;
		color: var(--text-muted);
	}

	.qt-duration {
		color: var(--text-muted);
		font-size: 0.6875rem;
	}

	.qt-sep {
		width: 1px;
		height: 18px;
		background: var(--border);
		margin: 0 2px;
		flex-shrink: 0;
	}

	.qt-dot {
		width: 5px;
		height: 5px;
		border-radius: 50%;
		background: var(--brand);
		margin-left: -2px;
		margin-top: -8px;
	}

	.qt-method-selector {
		display: flex;
		align-items: center;
		gap: 6px;
		margin-left: 8px;
	}

	.qt-select {
		background: var(--surface-subtle);
		border: 1px solid var(--border);
		color: var(--text-secondary);
		border-radius: var(--radius-sm);
		font-family: inherit;
		font-size: 0.75rem;
		padding: 3px 6px;
		height: 24px;
		outline: none;
		cursor: pointer;
		transition: border-color 100ms ease;
	}

	.qt-select:focus, .qt-select:hover {
		border-color: var(--brand);
	}

	.qt-info-wrap {
		position: relative;
		display: flex;
		align-items: center;
		color: var(--text-muted);
		cursor: help;
		background: none;
		border: none;
		padding: 0;
		font: inherit;
	}

	.qt-info-popover {
		position: absolute;
		top: 100%;
		left: 50%;
		transform: translateX(-50%) translateY(8px);
		width: 260px;
		padding: 10px 12px;
		background: var(--surface);
		border: 1px solid var(--border);
		border-radius: var(--radius-md);
		box-shadow: var(--shadow-lg);
		font-size: 0.75rem;
		line-height: 1.4;
		color: var(--text-secondary);
		z-index: 100;
		opacity: 0;
		visibility: hidden;
		transition: opacity 150ms ease, transform 150ms ease, visibility 150ms;
		pointer-events: none;
	}

	.qt-info-wrap:hover .qt-info-popover,
	.qt-info-wrap:focus-within .qt-info-popover {
		opacity: 1;
		visibility: visible;
		transform: translateX(-50%) translateY(4px);
	}

	.qt-info-popover strong {
		color: var(--text-primary);
		font-weight: 600;
	}
	
	.qt-info-icon:hover {
		color: var(--text-primary);
	}
</style>
