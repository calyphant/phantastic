<!-- src/lib/components/ai/AiAssistantPanel.svelte -->
<script lang="ts">
	import {
		naturalLanguageToSql,
		explainSql,
		getAiQuota,
		type AiQuota,
	} from '$lib/api/ai';
	import { toasts } from '$lib/stores/toasts.svelte';

	interface Props {
		connectionId: string;
		schemaContext?: string;
		onSqlGenerated?: (sql: string) => void;
		onclose: () => void;
	}

	let { connectionId, schemaContext, onSqlGenerated, onclose }: Props = $props();

	type Mode = 'nl2sql' | 'explain';

	let mode         = $state<Mode>('nl2sql');
	let prompt       = $state('');
	let sqlToExplain = $state('');
	let result       = $state('');
	let loading      = $state(false);
	let quota        = $state<AiQuota | null>(null);
	let quotaLoaded  = $state(false);

	async function loadQuota() {
		try {
			quota = await getAiQuota();
			quotaLoaded = true;
		} catch { /* silent */ }
	}

	async function generate() {
		if (!prompt.trim()) return;
		loading = true;
		result = '';
		try {
			const res = await naturalLanguageToSql(connectionId, {
				natural_language: prompt,
				connection_id: connectionId,
				schema_context: schemaContext ?? null,
			});
			result = res.sql;
			await loadQuota();
		} catch (e: any) {
			if (e?.status === 429) {
				toasts.error('Daily AI quota reached', { description: 'Resets tomorrow.' });
			} else {
				toasts.error('AI request failed');
			}
		} finally {
			loading = false;
		}
	}

	async function explain() {
		if (!sqlToExplain.trim()) return;
		loading = true;
		result = '';
		try {
			const res = await explainSql(connectionId, { sql: sqlToExplain });
			result = res.explanation;
			await loadQuota();
		} catch {
			toasts.error('AI request failed');
		} finally {
			loading = false;
		}
	}

	function handleKeydown(e: KeyboardEvent) {
		if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
			if (mode === 'nl2sql') generate();
			else explain();
		}
		if (e.key === 'Escape') onclose();
	}

	function useResult() {
		if (result && onSqlGenerated) {
			onSqlGenerated(result);
			onclose();
		}
	}

	const quotaColor = $derived(() => {
		if (!quota) return 'var(--text-muted)';
		const pct = quota.remaining / quota.daily_limit;
		if (pct > 0.5) return 'var(--success)';
		if (pct > 0.2) return 'var(--warning)';
		return 'var(--error)';
	});
</script>

<div class="ai-panel" role="complementary" aria-label="AI Assistant">
	<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
	<div class="ai-panel-inner" onkeydown={handleKeydown} role="presentation" tabindex="-1">

		<!-- Header -->
		<div class="ai-panel-header">
			<div class="ai-panel-title-row">
				<span class="ai-icon" aria-hidden="true">✦</span>
				<h2 class="ai-panel-title">AI Assistant</h2>
			</div>
			<button class="ai-close" onclick={onclose} aria-label="Close AI panel">
				<svg xmlns="http://www.w3.org/2000/svg" width="15" height="15" viewBox="0 0 24 24"
					fill="none" stroke="currentColor" stroke-width="2.5"
					stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
					<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
				</svg>
			</button>
		</div>

		<!-- Mode tabs -->
		<div class="ai-mode-tabs">
			<button
				class="ai-mode-tab"
				class:active={mode === 'nl2sql'}
				onclick={() => { mode = 'nl2sql'; result = ''; }}
			>
				<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24"
					fill="none" stroke="currentColor" stroke-width="2"
					stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
					<polyline points="4 17 10 11 4 5"/><line x1="12" y1="19" x2="20" y2="19"/>
				</svg>
				Text → SQL
			</button>
			<button
				class="ai-mode-tab"
				class:active={mode === 'explain'}
				onclick={() => { mode = 'explain'; result = ''; }}
			>
				<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24"
					fill="none" stroke="currentColor" stroke-width="2"
					stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
					<circle cx="12" cy="12" r="10"/>
					<line x1="12" y1="8" x2="12" y2="12"/>
					<line x1="12" y1="16" x2="12.01" y2="16"/>
				</svg>
				Explain SQL
			</button>
		</div>

		<!-- Body -->
		<div class="ai-panel-body">
			{#if mode === 'nl2sql'}
				<div class="ai-field">
					<label class="ai-label" for="ai-prompt">Describe what you want</label>
					<textarea
						id="ai-prompt"
						class="ai-textarea"
						placeholder="e.g. Show me the top 10 users by total orders in the last 30 days"
						bind:value={prompt}
						rows={4}
					></textarea>
					<p class="ai-hint">Press <kbd>⌘↵</kbd> to generate</p>
				</div>
			{:else}
				<div class="ai-field">
					<label class="ai-label" for="ai-sql-input">SQL to explain</label>
					<textarea
						id="ai-sql-input"
						class="ai-textarea ai-mono"
						placeholder="SELECT * FROM users WHERE ..."
						bind:value={sqlToExplain}
						rows={4}
					></textarea>
					<p class="ai-hint">Press <kbd>⌘↵</kbd> to explain</p>
				</div>
			{/if}

			<!-- Generate button -->
			<button
				class="ai-generate-btn"
				onclick={mode === 'nl2sql' ? generate : explain}
				disabled={loading || (mode === 'nl2sql' ? !prompt.trim() : !sqlToExplain.trim())}
			>
				{#if loading}
					<svg class="animate-spin" xmlns="http://www.w3.org/2000/svg" width="14" height="14"
						viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3"
						stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
						<path d="M21 12a9 9 0 1 1-6.219-8.56"/>
					</svg>
					Thinking…
				{:else}
					<span aria-hidden="true">✦</span>
					{mode === 'nl2sql' ? 'Generate SQL' : 'Explain'}
				{/if}
			</button>

			<!-- Result -->
			{#if result}
				<div class="ai-result animate-fade-in-up">
					<div class="ai-result-header">
						<span class="ai-result-label">
							{mode === 'nl2sql' ? 'Generated SQL' : 'Explanation'}
						</span>
						{#if mode === 'nl2sql' && onSqlGenerated}
							<button class="ai-use-btn" onclick={useResult}>
								Use in query →
							</button>
						{/if}
					</div>
					{#if mode === 'nl2sql'}
						<pre class="ai-result-sql">{result}</pre>
					{:else}
						<p class="ai-result-text">{result}</p>
					{/if}
				</div>
			{/if}
		</div>

		<!-- Footer: quota -->
		<div class="ai-panel-footer">
			{#if !quotaLoaded}
				<button class="ai-quota-load" onclick={loadQuota}>Check quota</button>
			{:else if quota}
				<div class="ai-quota">
					<span class="ai-quota-label">Daily quota</span>
					<div class="ai-quota-bar">
						<div
							class="ai-quota-fill"
							style="width: {(quota.remaining / quota.daily_limit) * 100}%; background: {quotaColor()};"
						></div>
					</div>
					<span class="ai-quota-num" style="color: {quotaColor()};">
						{quota.remaining}/{quota.daily_limit}
					</span>
				</div>
			{/if}
		</div>

	</div>
</div>

<style>
	.ai-panel {
		display: flex;
		flex-direction: column;
		height: 100%;
		background: var(--surface);
		border-left: 1px solid var(--border);
	}

	.ai-panel-inner {
		display: flex;
		flex-direction: column;
		height: 100%;
		outline: none;
	}

	.ai-panel-header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: 14px 16px;
		border-bottom: 1px solid var(--border);
		flex-shrink: 0;
	}

	.ai-panel-title-row {
		display: flex;
		align-items: center;
		gap: 8px;
	}

	.ai-icon {
		color: var(--pulse);
		font-size: 1rem;
	}

	.ai-panel-title {
		font-size: 0.9375rem;
		font-weight: 600;
		color: var(--text-primary);
		margin: 0;
	}

	.ai-close {
		background: none;
		border: none;
		padding: 4px;
		cursor: pointer;
		color: var(--text-muted);
		border-radius: var(--radius-md);
		display: flex;
		transition: color 100ms ease, background 100ms ease;
	}
	.ai-close:hover { color: var(--text-primary); background: var(--surface-subtle); }

	.ai-mode-tabs {
		display: flex;
		gap: 0;
		border-bottom: 1px solid var(--border);
		flex-shrink: 0;
	}

	.ai-mode-tab {
		flex: 1;
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 6px;
		padding: 8px;
		background: none;
		border: none;
		border-bottom: 2px solid transparent;
		cursor: pointer;
		font-size: 0.75rem;
		font-weight: 500;
		color: var(--text-muted);
		transition: color 100ms ease, border-color 100ms ease, background 100ms ease;
	}

	.ai-mode-tab:hover { color: var(--text-primary); background: var(--surface-subtle); }
	.ai-mode-tab.active { color: var(--pulse); border-color: var(--pulse); }

	.ai-panel-body {
		flex: 1;
		overflow-y: auto;
		padding: 16px;
		display: flex;
		flex-direction: column;
		gap: 12px;
	}

	.ai-field { display: flex; flex-direction: column; gap: 6px; }

	.ai-label {
		font-size: 0.6875rem;
		font-weight: 600;
		letter-spacing: 0.05em;
		text-transform: uppercase;
		color: var(--text-muted);
	}

	.ai-textarea {
		width: 100%;
		padding: 10px 12px;
		font-family: var(--font-sans);
		font-size: 0.8125rem;
		color: var(--text-primary);
		background: var(--surface-subtle);
		border: 1px solid var(--border);
		border-radius: var(--radius-md);
		outline: none;
		resize: vertical;
		line-height: 1.5;
		transition: border-color 120ms ease;
	}

	.ai-textarea::placeholder { color: var(--text-muted); }
	.ai-textarea:focus { border-color: var(--pulse); box-shadow: 0 0 0 3px color-mix(in srgb, var(--pulse) 15%, transparent); }

	.ai-mono { font-family: var(--font-mono); font-size: 0.75rem; }

	.ai-hint {
		font-size: 0.625rem;
		color: var(--text-muted);
		margin: 0;
	}

	.ai-hint kbd {
		font-family: var(--font-mono);
		background: var(--surface);
		border: 1px solid var(--border);
		border-radius: var(--radius-xs);
		padding: 1px 4px;
		font-size: 0.625rem;
	}

	.ai-generate-btn {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 8px;
		width: 100%;
		padding: 10px;
		background: linear-gradient(135deg, var(--pulse) 0%, var(--brand) 100%);
		color: white;
		border: none;
		border-radius: var(--radius-md);
		cursor: pointer;
		font-size: 0.875rem;
		font-weight: 600;
		transition: opacity 150ms ease, transform 100ms ease;
	}

	.ai-generate-btn:hover:not(:disabled) { opacity: 0.92; transform: translateY(-1px); }
	.ai-generate-btn:active:not(:disabled) { transform: translateY(0); }
	.ai-generate-btn:disabled { opacity: 0.45; cursor: not-allowed; }

	.ai-result {
		background: var(--surface-subtle);
		border: 1px solid var(--border);
		border-left: 3px solid var(--pulse);
		border-radius: var(--radius-md);
		overflow: hidden;
	}

	.ai-result-header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: 8px 12px;
		border-bottom: 1px solid var(--border);
	}

	.ai-result-label {
		font-size: 0.6875rem;
		font-weight: 600;
		letter-spacing: 0.05em;
		text-transform: uppercase;
		color: var(--text-muted);
	}

	.ai-use-btn {
		background: none;
		border: none;
		padding: 0;
		font-size: 0.6875rem;
		color: var(--pulse);
		cursor: pointer;
		font-weight: 500;
		transition: color 100ms ease;
	}
	.ai-use-btn:hover { color: var(--brand); }

	.ai-result-sql {
		font-family: var(--font-mono);
		font-size: 0.75rem;
		color: var(--text-primary);
		padding: 12px;
		margin: 0;
		overflow-x: auto;
		white-space: pre-wrap;
		line-height: 1.6;
	}

	.ai-result-text {
		font-size: 0.8125rem;
		color: var(--text-secondary);
		padding: 12px;
		margin: 0;
		line-height: 1.6;
	}

	.ai-panel-footer {
		padding: 10px 16px;
		border-top: 1px solid var(--border);
		flex-shrink: 0;
	}

	.ai-quota {
		display: flex;
		align-items: center;
		gap: 8px;
	}

	.ai-quota-label {
		font-size: 0.6875rem;
		color: var(--text-muted);
		flex-shrink: 0;
	}

	.ai-quota-bar {
		flex: 1;
		height: 4px;
		background: var(--surface-subtle);
		border-radius: 999px;
		overflow: hidden;
	}

	.ai-quota-fill {
		height: 100%;
		border-radius: 999px;
		transition: width 400ms var(--ease-out);
	}

	.ai-quota-num {
		font-size: 0.625rem;
		font-family: var(--font-mono);
		font-weight: 600;
		flex-shrink: 0;
	}

	.ai-quota-load {
		background: none;
		border: none;
		padding: 0;
		font-size: 0.6875rem;
		color: var(--text-muted);
		cursor: pointer;
		transition: color 100ms ease;
	}
	.ai-quota-load:hover { color: var(--pulse); }
</style>
