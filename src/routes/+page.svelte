<script lang="ts">
	import { theme } from '$lib/stores/theme.svelte';
	import logo from '$lib/assets/logo.svg';

	let mouseX = $state(50);
	let mouseY = $state(50);
	let isHovering = $state(false);

	function handleMouseMove(e: MouseEvent) {
		const target = e.currentTarget as HTMLElement;
		const rect = target.getBoundingClientRect();
		mouseX = ((e.clientX - rect.left) / rect.width) * 100;
		mouseY = ((e.clientY - rect.top) / rect.height) * 100;
	}

	const features = [
		{
			icon: '⊞',
			title: 'Spreadsheet Editing',
			desc: 'Edit your tables like a spreadsheet. Add, update, delete rows — no SQL required.'
		},
		{
			icon: '◇',
			title: 'Visual Schema Builder',
			desc: 'Design tables, columns, and relationships visually. Export clean SQL instantly.'
		},
		{
			icon: '↹',
			title: 'Smart Migrations',
			desc: 'Auto-detect schema changes, generate migrations, track history, and roll back safely.'
		},
		{
			icon: '⚡',
			title: 'AI-Powered Queries',
			desc: 'Describe what you need in plain English. Get optimized SQL and index suggestions.'
		},
		{
			icon: '◎',
			title: 'Real-time Monitoring',
			desc: 'Track table sizes, storage usage, slow queries, and performance — all in one view.'
		},
		{
			icon: '⊕',
			title: 'Team Collaboration',
			desc: 'Share workspaces with your team. Comment on schema changes, control access levels.'
		}
	];
</script>

<svelte:head>
	<title>Calyphant — Your Postgres Workspace</title>
	<meta
		name="description"
		content="One workspace for your entire PostgreSQL workflow. Edit tables, design schemas, run migrations, and collaborate — all from your browser."
	/>
</svelte:head>

<div class="landing">
	<!-- ─── Nav ─── -->
	<nav class="nav">
		<div class="nav-inner">
			<a href="/" class="logo" aria-label="Calyphant home">
				<img src={logo} alt="Calyphant" class="logo-icon" />
				<span class="logo-text">Calyphant</span>
			</a>
			<div class="nav-links">
				<a href="/docs/" class="nav-link">Docs</a>
				<a href="/dashboard" class="nav-link">Dashboard</a>
				<button
					class="theme-toggle"
					onclick={() => theme.toggleSimple()}
					aria-label="Toggle theme"
				>
					{theme.isDark ? '☀' : '☾'}
				</button>
				<a href="/login" class="btn btn-secondary btn-sm">Log in</a>
				<a href="/register" class="btn btn-primary btn-sm">Get Started</a>
			</div>
		</div>
	</nav>

	<!-- ─── Hero ─── -->
	<section
		class="hero"
		onmousemove={handleMouseMove}
		onmouseenter={() => (isHovering = true)}
		onmouseleave={() => (isHovering = false)}
		role="presentation"
		style="--mx: {mouseX}%; --my: {mouseY}%;"
	>
		<div class="hero-glow" class:active={isHovering}></div>

		<!-- Floating grid dots -->
		<div class="hero-grid">
			{#each Array(48) as _, i (i)}
				<span class="grid-dot"></span>
			{/each}
		</div>

		<div class="hero-content">
			<div class="hero-badge">
				<span class="dot dot-brand"></span>
				PostgreSQL Workspace
			</div>
			<h1 class="hero-title">
				One workspace for<br />your entire Postgres workflow
			</h1>
			<p class="hero-subtitle">
				Connect any database. Edit tables like spreadsheets. Design schemas visually.
				Run migrations. Monitor performance. Collaborate with your team — all from one lightweight tool.
			</p>
			<div class="hero-actions">
				<a href="/register" class="btn btn-primary btn-lg">Get Started Free</a>
				<a href="/dashboard" class="btn btn-secondary btn-lg">Open Dashboard</a>
			</div>
			<div class="hero-hint">
				<code class="hero-url">postgresql://user:pass@host:5432/mydb</code>
				<span class="hero-hint-text">Paste your connection URL and go</span>
			</div>
		</div>
	</section>

	<!-- ─── Features ─── -->
	<section class="features">
		<div class="features-header">
			<h2 class="section-title">Everything you need. Nothing you don't.</h2>
			<p class="section-subtitle">
				Replace PostgreSQL management complexity with one clean workspace.
			</p>
		</div>
		<div class="features-grid">
			{#each features as feature (feature.title)}
				<div class="feature-card">
					<span class="feature-icon">{feature.icon}</span>
					<h3 class="feature-title">{feature.title}</h3>
					<p class="feature-desc">{feature.desc}</p>
				</div>
			{/each}
		</div>
	</section>

	<!-- ─── CTA ─── -->
	<section class="cta">
		<div class="cta-inner">
			<h2 class="cta-title">Ready to simplify your Postgres workflow?</h2>
			<p class="cta-subtitle">
				Get started in seconds — just paste your database URL.
			</p>
			<a href="/register" class="btn btn-primary btn-lg">Start for Free</a>
		</div>
	</section>

	<!-- ─── Footer ─── -->
	<footer class="footer">
		<div class="footer-inner">
			<div class="footer-brand">
				<img src={logo} alt="Calyphant" class="logo-icon" />
				<span class="logo-text">Calyphant</span>
			</div>
			<div class="footer-links">
				<a href="/docs/">Documentation</a>
				<a href="/login">Log in</a>
				<a href="/register">Sign up</a>
			</div>
			<div class="footer-copy">
				© {new Date().getFullYear()} Calyphant. All rights reserved.
			</div>
		</div>
	</footer>
</div>

<style>
	/* ─── Layout ─── */
	.landing {
		min-height: 100dvh;
		background: var(--bg);
		overflow-x: hidden;
	}

	/* ─── Nav ─── */
	.nav {
		position: fixed;
		top: 0;
		left: 0;
		right: 0;
		z-index: var(--z-sticky);
		backdrop-filter: blur(12px) saturate(1.5);
		-webkit-backdrop-filter: blur(12px) saturate(1.5);
		background: color-mix(in srgb, var(--bg) 80%, transparent);
		border-bottom: 1px solid var(--border);
	}

	.nav-inner {
		max-width: 1120px;
		margin: 0 auto;
		padding: 0 var(--space-6);
		height: 56px;
		display: flex;
		align-items: center;
		justify-content: space-between;
	}

	.logo {
		display: flex;
		align-items: center;
		gap: var(--space-2);
		text-decoration: none;
		color: var(--text-primary);
	}

	.logo-icon {
		height: 1.25rem;
		width: auto;
		color: var(--brand);
	}

	.logo-text {
		font-family: var(--font-display);
		font-size: 0.9375rem;
		font-weight: 500;
		letter-spacing: -0.01em;
	}

	.nav-links {
		display: flex;
		align-items: center;
		gap: var(--space-4);
	}

	.nav-link {
		font-size: 0.8125rem;
		color: var(--text-secondary);
		text-decoration: none;
		transition: color var(--duration-fast) var(--ease-out);
	}

	.nav-link:hover {
		color: var(--text-primary);
	}

	.theme-toggle {
		background: none;
		border: 1px solid var(--border);
		border-radius: var(--radius-md);
		padding: 4px 8px;
		cursor: pointer;
		font-size: 0.875rem;
		color: var(--text-secondary);
		transition: all var(--duration-fast) var(--ease-out);
		line-height: 1;
	}

	.theme-toggle:hover {
		border-color: var(--border-strong);
		color: var(--text-primary);
		background: var(--surface-subtle);
	}

	/* ─── Hero ─── */
	.hero {
		position: relative;
		min-height: 92vh;
		display: flex;
		align-items: center;
		justify-content: center;
		overflow: hidden;
		padding: 120px var(--space-6) 80px;
	}

	.hero-glow {
		position: absolute;
		inset: 0;
		opacity: 0;
		transition: opacity 0.6s ease;
		background: radial-gradient(
			600px circle at var(--mx) var(--my),
			color-mix(in srgb, var(--brand) 8%, transparent),
			transparent 60%
		);
		pointer-events: none;
	}

	.hero-glow.active {
		opacity: 1;
	}

	.hero-grid {
		position: absolute;
		inset: 0;
		display: grid;
		grid-template-columns: repeat(8, 1fr);
		grid-template-rows: repeat(6, 1fr);
		gap: 0;
		pointer-events: none;
		opacity: 0.25;
	}

	.grid-dot {
		display: flex;
		align-items: center;
		justify-content: center;
	}

	.grid-dot::after {
		content: '';
		width: 1px;
		height: 1px;
		background: var(--text-muted);
		border-radius: 50%;
	}

	.hero-content {
		position: relative;
		z-index: 1;
		text-align: center;
		max-width: 680px;
	}

	.hero-badge {
		display: inline-flex;
		align-items: center;
		gap: var(--space-2);
		padding: 4px 14px 4px 10px;
		background: var(--surface);
		border: 1px solid var(--border);
		border-radius: 100px;
		font-size: 0.75rem;
		font-weight: 500;
		color: var(--text-secondary);
		margin-bottom: var(--space-8);
		box-shadow: var(--shadow-xs);
	}

	.hero-title {
		font-size: clamp(2rem, 5vw, 3.25rem);
		font-weight: 700;
		line-height: 1.1;
		letter-spacing: -0.035em;
		color: var(--text-primary);
		margin: 0 0 var(--space-6);
	}

	.hero-subtitle {
		font-size: 1.0625rem;
		line-height: 1.7;
		color: var(--text-secondary);
		margin: 0 auto var(--space-10);
		max-width: 540px;
	}

	.hero-actions {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: var(--space-4);
		margin-bottom: var(--space-12);
	}

	.hero-hint {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: var(--space-2);
	}

	.hero-url {
		font-family: var(--font-mono);
		font-size: 0.75rem;
		padding: 6px 16px;
		background: var(--surface-subtle);
		border: 1px solid var(--border);
		border-radius: var(--radius-lg);
		color: var(--text-muted);
		letter-spacing: -0.01em;
	}

	.hero-hint-text {
		font-size: 0.6875rem;
		color: var(--text-muted);
	}

	/* ─── Features ─── */
	.features {
		padding: 100px var(--space-6);
		max-width: 1120px;
		margin: 0 auto;
	}

	.features-header {
		text-align: center;
		margin-bottom: 64px;
	}

	.section-title {
		font-size: clamp(1.375rem, 3vw, 1.875rem);
		font-weight: 600;
		letter-spacing: -0.03em;
		margin: 0 0 var(--space-3);
	}

	.section-subtitle {
		font-size: 0.9375rem;
		color: var(--text-muted);
		margin: 0;
	}

	.features-grid {
		display: grid;
		grid-template-columns: repeat(3, 1fr);
		gap: var(--space-6);
	}

	.feature-card {
		padding: var(--space-8);
		background: var(--surface);
		border: 1px solid var(--border);
		border-radius: var(--radius-xl);
		transition: all var(--duration-base) var(--ease-out);
	}

	.feature-card:hover {
		border-color: var(--border-strong);
		box-shadow: var(--shadow-md);
		transform: translateY(-2px);
	}

	.feature-icon {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 40px;
		height: 40px;
		background: var(--brand-subtle);
		color: var(--brand);
		border-radius: var(--radius-lg);
		font-size: 1.125rem;
		margin-bottom: var(--space-5);
	}

	.feature-title {
		font-size: 0.9375rem;
		font-weight: 600;
		margin: 0 0 var(--space-2);
		letter-spacing: -0.01em;
	}

	.feature-desc {
		font-size: 0.8125rem;
		color: var(--text-muted);
		line-height: 1.65;
		margin: 0;
	}

	/* ─── CTA ─── */
	.cta {
		padding: 80px var(--space-6);
	}

	.cta-inner {
		max-width: 640px;
		margin: 0 auto;
		text-align: center;
		padding: 64px var(--space-8);
		background: var(--surface);
		border: 1px solid var(--border);
		border-radius: var(--radius-2xl);
		box-shadow: var(--shadow-lg);
	}

	.cta-title {
		font-size: clamp(1.25rem, 2.5vw, 1.625rem);
		font-weight: 600;
		letter-spacing: -0.02em;
		margin: 0 0 var(--space-3);
	}

	.cta-subtitle {
		font-size: 0.875rem;
		color: var(--text-muted);
		margin: 0 0 var(--space-8);
	}

	/* ─── Footer ─── */
	.footer {
		border-top: 1px solid var(--border);
		padding: var(--space-10) var(--space-6);
	}

	.footer-inner {
		max-width: 1120px;
		margin: 0 auto;
		display: flex;
		align-items: center;
		justify-content: space-between;
	}

	.footer-brand {
		display: flex;
		align-items: center;
		gap: var(--space-2);
	}

	.footer-links {
		display: flex;
		gap: var(--space-6);
	}

	.footer-links a {
		font-size: 0.8125rem;
		color: var(--text-muted);
		text-decoration: none;
		transition: color var(--duration-fast) var(--ease-out);
	}

	.footer-links a:hover {
		color: var(--text-primary);
	}

	.footer-copy {
		font-size: 0.75rem;
		color: var(--text-muted);
	}

	/* ─── Responsive ─── */
	@media (max-width: 768px) {
		.nav-links {
			gap: var(--space-3);
		}

		.nav-link {
			display: none;
		}

		.features-grid {
			grid-template-columns: 1fr;
		}

		.hero-actions {
			flex-direction: column;
		}

		.footer-inner {
			flex-direction: column;
			gap: var(--space-6);
			text-align: center;
		}
	}

	@media (max-width: 1024px) and (min-width: 769px) {
		.features-grid {
			grid-template-columns: repeat(2, 1fr);
		}
	}
</style>
