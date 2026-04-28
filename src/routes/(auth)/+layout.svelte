<!-- src/routes/(auth)/+layout.svelte -->
<script lang="ts">
	import type { Snippet } from 'svelte';
	import ThemeToggle from '$lib/components/layout/ThemeToggle.svelte';

	let { children }: { children: Snippet } = $props();
</script>

<div class="auth-shell">
	<!-- ── Left panel: brand ── -->
	<aside class="auth-brand" aria-hidden="true">
		<div class="brand-inner">
			<!-- Wordmark -->
			<div class="wordmark">
				<span class="wordmark-icon">
					<svg width="28" height="28" viewBox="0 0 28 28" fill="none" xmlns="http://www.w3.org/2000/svg">
						<rect width="28" height="28" rx="7" fill="var(--brand)"/>
						<path d="M8 14C8 10.686 10.686 8 14 8C16.093 8 17.933 9.06 19 10.667" stroke="white" stroke-width="2" stroke-linecap="round"/>
						<circle cx="14" cy="14" r="2.5" fill="white"/>
						<path d="M20 14C20 17.314 17.314 20 14 20C11.907 20 10.067 18.94 9 17.333" stroke="white" stroke-width="2" stroke-linecap="round"/>
					</svg>
				</span>
				<span class="wordmark-text">Calyphant</span>
			</div>

			<!-- Tagline -->
			<p class="tagline">Your PostgreSQL workspace.<br />Every database, one place.</p>

			<!-- Feature list -->
			<ul class="feature-list" role="list">
				{#each [
					{ icon: '⬡', text: 'Visual schema editor & migrations' },
					{ icon: '◫', text: 'Spreadsheet-style table editing' },
					{ icon: '◈', text: 'Real-time monitoring & AI assist' },
					{ icon: '⬙', text: 'Backups, diffs & team workspaces' },
				] as f (f.text)}
					<li class="feature-item">
						<span class="feature-icon" aria-hidden="true">{f.icon}</span>
						{f.text}
					</li>
				{/each}
			</ul>

			<!-- Decorative grid -->
			<div class="deco-grid" aria-hidden="true">
				{#each Array(48) as _, i (i)}
					<span class="deco-cell"></span>
				{/each}
			</div>
		</div>
	</aside>

	<!-- ── Right panel: form ── -->
	<main class="auth-form-panel">
		<!-- Theme toggle top-right -->
		<div class="auth-topbar">
			<ThemeToggle />
		</div>

		<div class="auth-form-inner">
			{@render children()}
		</div>
	</main>
</div>

<style>
	.auth-shell {
		display: grid;
		grid-template-columns: 1fr 1fr;
		min-height: 100dvh;
		background: var(--bg);
	}

	/* ── Left brand panel ── */
	.auth-brand {
		background: var(--surface);
		border-right: 1px solid var(--border);
		position: relative;
		overflow: hidden;
		display: flex;
		align-items: stretch;
	}

	.brand-inner {
		padding: 56px 52px;
		display: flex;
		flex-direction: column;
		gap: 32px;
		position: relative;
		z-index: 1;
		width: 100%;
	}

	.wordmark {
		display: flex;
		align-items: center;
		gap: 10px;
	}

	.wordmark-text {
		font-family: var(--font-mono);
		font-size: 1.125rem;
		font-weight: 500;
		letter-spacing: -0.03em;
		color: var(--text-primary);
	}

	.tagline {
		font-family: var(--font-sans);
		font-size: 1.5rem;
		font-weight: 600;
		line-height: 1.35;
		letter-spacing: -0.025em;
		color: var(--text-primary);
		margin: 0;
		max-width: 320px;
	}

	.feature-list {
		list-style: none;
		padding: 0;
		margin: 0;
		display: flex;
		flex-direction: column;
		gap: 12px;
	}

	.feature-item {
		display: flex;
		align-items: center;
		gap: 10px;
		font-size: 0.8125rem;
		color: var(--text-secondary);
		line-height: 1.4;
	}

	.feature-icon {
		font-size: 0.875rem;
		color: var(--brand);
		width: 18px;
		text-align: center;
		flex-shrink: 0;
	}

	/* Decorative dot grid — bottom right of brand panel */
	.deco-grid {
		position: absolute;
		bottom: 32px;
		right: 32px;
		display: grid;
		grid-template-columns: repeat(8, 10px);
		gap: 6px;
		opacity: 0.18;
	}

	.deco-cell {
		width: 3px;
		height: 3px;
		border-radius: 50%;
		background: var(--text-muted);
	}

	/* ── Right form panel ── */
	.auth-form-panel {
		display: flex;
		flex-direction: column;
		position: relative;
	}

	.auth-topbar {
		display: flex;
		justify-content: flex-end;
		padding: 20px 28px;
	}

	.auth-form-inner {
		flex: 1;
		display: flex;
		align-items: center;
		justify-content: center;
		padding: 24px 28px 56px;
	}

	/* ── Mobile: stack vertically ── */
	@media (max-width: 768px) {
		.auth-shell {
			grid-template-columns: 1fr;
		}

		.auth-brand {
			display: none;
		}
	}
</style>
