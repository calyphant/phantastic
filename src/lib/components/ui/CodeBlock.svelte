<!-- src/lib/components/ui/CodeBlock.svelte -->
<script lang="ts">
	import { copyToClipboard } from '$lib/utils/clipboard';
	import { toasts } from '$lib/stores/toasts.svelte';

	interface Props {
		code: string;
		language?: string;
		maxHeight?: string;
		showCopy?: boolean;
		showLineNumbers?: boolean;
		class?: string;
	}

	let {
		code,
		language = 'sql',
		maxHeight = '400px',
		showCopy = true,
		showLineNumbers = false,
		class: className = '',
	}: Props = $props();

	let copied = $state(false);

	async function copy() {
		const ok = await copyToClipboard(code);
		if (ok) {
			copied = true;
			setTimeout(() => (copied = false), 2000);
		} else {
			toasts.error('Failed to copy');
		}
	}

	// Very lightweight SQL keyword highlighting via regex — no external dep
	function highlight(raw: string): string {
		if (language !== 'sql') return escapeHtml(raw);

		const keywords = [
			'SELECT','FROM','WHERE','INSERT','INTO','VALUES','UPDATE','SET',
			'DELETE','CREATE','TABLE','DROP','ALTER','ADD','COLUMN','INDEX',
			'UNIQUE','PRIMARY','KEY','FOREIGN','REFERENCES','ON','CASCADE',
			'RESTRICT','NOT','NULL','DEFAULT','IF','EXISTS','TYPE','ENUM',
			'CONSTRAINT','CHECK','BEGIN','COMMIT','ROLLBACK','TRANSACTION',
			'GRANT','REVOKE','WITH','AS','RETURNS','LANGUAGE','FUNCTION',
			'TRIGGER','VIEW','MATERIALIZED','SCHEMA','DATABASE','EXTENSION',
			'RENAME','TO','ORDER','BY','GROUP','HAVING','LIMIT','OFFSET',
			'JOIN','INNER','LEFT','RIGHT','OUTER','FULL','CROSS','NATURAL',
			'UNION','INTERSECT','EXCEPT','DISTINCT','ALL','IN','IS','LIKE',
			'ILIKE','BETWEEN','AND','OR','NOT','TRUE','FALSE','RETURNING',
			'USING','EXECUTE','PERFORM','RAISE','NOTICE','EXCEPTION',
		];

		let result = escapeHtml(raw);

		// Highlight strings (single-quoted)
		result = result.replace(/'([^']*)'/g, `<span class="tok-string">'$1'</span>`);

		// Highlight comments
		result = result.replace(/--(.*?)(\n|$)/g, `<span class="tok-comment">--$1</span>$2`);
		result = result.replace(/\/\*[\s\S]*?\*\//g, (m) => `<span class="tok-comment">${m}</span>`);

		// Highlight numbers
		result = result.replace(/\b(\d+\.?\d*)\b/g, `<span class="tok-number">$1</span>`);

		// Highlight keywords (case-insensitive, word boundary)
		const kwRegex = new RegExp(`\\b(${keywords.join('|')})\\b`, 'gi');
		result = result.replace(kwRegex, `<span class="tok-keyword">$1</span>`);

		return result;
	}

	function escapeHtml(str: string): string {
		return str
			.replace(/&/g, '&amp;')
			.replace(/</g, '&lt;')
			.replace(/>/g, '&gt;')
			.replace(/"/g, '&quot;');
	}

	const lines = $derived(code.split('\n'));
</script>

<div class="code-block {className}">
	{#if showCopy}
		<button
			class="copy-btn"
			onclick={copy}
			aria-label={copied ? 'Copied!' : 'Copy code'}
			title={copied ? 'Copied!' : 'Copy'}
		>
			{#if copied}
				<svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24"
					fill="none" stroke="currentColor" stroke-width="2.5"
					stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
					<polyline points="20 6 9 17 4 12"/>
				</svg>
				Copied
			{:else}
				<svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24"
					fill="none" stroke="currentColor" stroke-width="2"
					stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
					<rect x="9" y="9" width="13" height="13" rx="2" ry="2"/>
					<path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>
				</svg>
				Copy
			{/if}
		</button>
	{/if}

	{#if language}
		<span class="lang-badge">{language.toUpperCase()}</span>
	{/if}

	<div class="code-scroll" style="max-height: {maxHeight};">
		<table class="code-table" aria-label="Code block">
			<tbody>
				{#each lines as line, i (i)}
					<tr>
						{#if showLineNumbers}
							<td class="line-num" aria-hidden="true">{i + 1}</td>
						{/if}
						<td class="line-code">
							<!-- eslint-disable-next-line svelte/no-at-html-tags -->
							<code>{@html highlight(line) || ' '}</code>
						</td>
					</tr>
				{/each}
			</tbody>
		</table>
	</div>
</div>

<style>
	.code-block {
		position: relative;
		background: var(--surface-subtle);
		border: 1px solid var(--border);
		border-radius: var(--radius-lg);
		overflow: hidden;
		font-family: var(--font-mono);
	}

	.copy-btn {
		position: absolute;
		top: 8px;
		right: 8px;
		z-index: 2;
		display: inline-flex;
		align-items: center;
		gap: 5px;
		padding: 4px 9px;
		background: var(--surface);
		border: 1px solid var(--border);
		border-radius: var(--radius-md);
		font-size: 0.6875rem;
		font-weight: 500;
		font-family: var(--font-sans);
		color: var(--text-secondary);
		cursor: pointer;
		transition: background 120ms ease, color 120ms ease, border-color 120ms ease;
		box-shadow: var(--shadow-xs);
	}

	.copy-btn:hover {
		background: var(--surface);
		border-color: var(--border-strong);
		color: var(--text-primary);
	}

	.lang-badge {
		position: absolute;
		top: 8px;
		left: 12px;
		font-size: 0.5625rem;
		font-weight: 700;
		letter-spacing: 0.08em;
		color: var(--text-muted);
		font-family: var(--font-mono);
		opacity: 0.6;
	}

	.code-scroll {
		overflow: auto;
		padding: 32px 0 12px;
	}

	.code-table {
		border-collapse: collapse;
		width: 100%;
		font-size: 0.8125rem;
		line-height: 1.7;
	}

	.line-num {
		padding: 0 12px 0 16px;
		color: var(--text-muted);
		font-size: 0.6875rem;
		text-align: right;
		user-select: none;
		opacity: 0.5;
		white-space: nowrap;
		vertical-align: top;
		min-width: 36px;
	}

	.line-code {
		padding: 0 20px 0 12px;
		white-space: pre;
	}

	.line-code code {
		background: none;
		border: none;
		padding: 0;
		font-family: inherit;
		font-size: inherit;
		color: var(--text-primary);
	}

	/* SQL token colors */
	:global(.tok-keyword) {
		color: var(--brand);
		font-weight: 600;
	}

	:global(.tok-string) {
		color: var(--success);
	}

	:global(.tok-number) {
		color: var(--dv-index);
	}

	:global(.tok-comment) {
		color: var(--text-muted);
		font-style: italic;
	}
</style>
