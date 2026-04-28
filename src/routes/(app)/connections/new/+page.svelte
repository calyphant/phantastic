<!-- src/routes/(app)/connections/new/+page.svelte -->
<script lang="ts">
	import { goto } from '$app/navigation';
	import { toasts } from '$lib/stores/toasts.svelte';
	import ConnectionForm from '$lib/components/connection/ConnectionForm.svelte';

	function handleSuccess(connectionId: string) {
		toasts.success('Connection saved', {
			description: 'You can now browse tables, run queries, and manage your schema.',
		});
		goto(`/connections/${connectionId}/overview`);
	}

	// Common DB provider hints
	const providers = [
		{ name: 'Neon',      icon: '🟢', url: 'https://neon.tech',     hint: 'Use connection string from project dashboard' },
		{ name: 'Supabase',  icon: '⚡', url: 'https://supabase.com',  hint: 'Settings → Database → Connection string (URI)' },
		{ name: 'Railway',   icon: '🚂', url: 'https://railway.app',   hint: 'Variables tab → DATABASE_URL' },
		{ name: 'Render',    icon: '🔷', url: 'https://render.com',    hint: 'Dashboard → your DB → Connection → External URL' },
		{ name: 'AWS RDS',   icon: '☁️', url: '',                      hint: 'postgres://user:pass@endpoint.rds.amazonaws.com:5432/db' },
		{ name: 'Local',     icon: '💻', url: '',                      hint: 'postgres://postgres:postgres@localhost:5432/mydb' },
	];
</script>

<svelte:head>
	<title>New Connection — Calyphant</title>
</svelte:head>

<div class="new-conn-page">
	<div class="new-conn-layout">

		<!-- ── Left: form ── -->
		<main class="new-conn-main">
			<header class="page-header">
				<a href="/dashboard" class="back-link">
					<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24"
						fill="none" stroke="currentColor" stroke-width="2.5"
						stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
						<line x1="19" y1="12" x2="5" y2="12"/>
						<polyline points="12 19 5 12 12 5"/>
					</svg>
					Back
				</a>
				<div class="header-text">
					<h1>New connection</h1>
					<p>Connect to any PostgreSQL database using a connection URL.</p>
				</div>
			</header>

			<div class="form-card card">
				<ConnectionForm onSuccess={handleSuccess} />
			</div>

			<!-- SSL notice -->
			<p class="ssl-notice">
				<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24"
					fill="none" stroke="currentColor" stroke-width="2"
					stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
					<rect x="3" y="11" width="18" height="11" rx="2" ry="2"/>
					<path d="M7 11V7a5 5 0 0 1 10 0v4"/>
				</svg>
				Connections are tested directly from your browser. Your URL is only stored after you explicitly save it.
			</p>
		</main>

		<!-- ── Right: provider hints ── -->
		<aside class="new-conn-aside">
			<h2 class="aside-title">Where to find your URL</h2>
			<div class="provider-list">
				{#each providers as p (p.name)}
					<div class="provider-item">
						<span class="provider-icon" aria-hidden="true">{p.icon}</span>
						<div class="provider-info">
							<span class="provider-name">{p.name}</span>
							<span class="provider-hint">{p.hint}</span>
						</div>
						{#if p.url}
							<a
								href={p.url}
								target="_blank"
								rel="noopener noreferrer"
								class="provider-link"
								aria-label="Open {p.name}"
							>
								<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24"
									fill="none" stroke="currentColor" stroke-width="2.5"
									stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
									<path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>
									<polyline points="15 3 21 3 21 9"/>
									<line x1="10" y1="14" x2="21" y2="3"/>
								</svg>
							</a>
						{/if}
					</div>
				{/each}
			</div>

			<!-- SSL hint -->
			<div class="aside-info-box">
				<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24"
					fill="none" stroke="currentColor" stroke-width="2"
					stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
					<circle cx="12" cy="12" r="10"/>
					<line x1="12" y1="16" x2="12" y2="12"/>
					<line x1="12" y1="8" x2="12.01" y2="8"/>
				</svg>
				<p>
					For cloud providers, append <code>?sslmode=require</code> to your URL
					if connections fail without it.
				</p>
			</div>
		</aside>
	</div>
</div>

<style>
	.new-conn-page {
		min-height: 100%;
		padding: 32px;
		background: var(--bg);
	}

	.new-conn-layout {
		display: grid;
		grid-template-columns: 1fr 320px;
		gap: 40px;
		max-width: 960px;
		margin: 0 auto;
	}

	/* ── Main form column ── */
	.new-conn-main {
		display: flex;
		flex-direction: column;
		gap: 16px;
		min-width: 0;
	}

	.page-header {
		display: flex;
		flex-direction: column;
		gap: 12px;
	}

	.back-link {
		display: inline-flex;
		align-items: center;
		gap: 5px;
		font-size: 0.8125rem;
		color: var(--text-muted);
		text-decoration: none;
		transition: color 120ms ease;
		width: fit-content;
	}

	.back-link:hover {
		color: var(--brand);
		text-decoration: none;
	}

	.header-text h1 {
		font-size: 1.375rem;
		font-weight: 700;
		letter-spacing: -0.025em;
		margin: 0 0 4px;
	}

	.header-text p {
		font-size: 0.8125rem;
		color: var(--text-muted);
		margin: 0;
	}

	.form-card {
		padding: 24px;
	}

	.ssl-notice {
		display: flex;
		align-items: center;
		gap: 6px;
		font-size: 0.6875rem;
		color: var(--text-muted);
		margin: 0;
	}

	/* ── Aside ── */
	.new-conn-aside {
		display: flex;
		flex-direction: column;
		gap: 16px;
		padding-top: 60px; /* align with form card */
	}

	.aside-title {
		font-size: 0.75rem;
		font-weight: 600;
		letter-spacing: 0.05em;
		text-transform: uppercase;
		color: var(--text-muted);
		margin: 0;
	}

	.provider-list {
		display: flex;
		flex-direction: column;
		gap: 2px;
	}

	.provider-item {
		display: flex;
		align-items: center;
		gap: 10px;
		padding: 10px 12px;
		border-radius: var(--radius-md);
		transition: background 120ms ease;
	}

	.provider-item:hover {
		background: var(--surface-subtle);
	}

	.provider-icon {
		font-size: 1.125rem;
		flex-shrink: 0;
		width: 24px;
		text-align: center;
	}

	.provider-info {
		flex: 1;
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: 1px;
	}

	.provider-name {
		font-size: 0.8125rem;
		font-weight: 500;
		color: var(--text-primary);
	}

	.provider-hint {
		font-size: 0.6875rem;
		color: var(--text-muted);
		font-family: var(--font-mono);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.provider-link {
		flex-shrink: 0;
		color: var(--text-muted);
		padding: 4px;
		border-radius: var(--radius-sm);
		display: flex;
		transition: color 120ms ease, background 120ms ease;
	}

	.provider-link:hover {
		color: var(--brand);
		background: var(--brand-subtle);
		text-decoration: none;
	}

	.aside-info-box {
		display: flex;
		gap: 8px;
		padding: 12px;
		background: var(--surface-subtle);
		border: 1px solid var(--border);
		border-radius: var(--radius-md);
		color: var(--text-muted);
	}

	.aside-info-box svg {
		flex-shrink: 0;
		margin-top: 1px;
	}

	.aside-info-box p {
		font-size: 0.75rem;
		line-height: 1.5;
		margin: 0;
		color: var(--text-muted);
	}

	.aside-info-box code {
		font-size: 0.6875rem;
	}

	/* ── Responsive ── */
	@media (max-width: 768px) {
		.new-conn-page {
			padding: 20px 16px;
		}

		.new-conn-layout {
			grid-template-columns: 1fr;
			gap: 24px;
		}

		.new-conn-aside {
			padding-top: 0;
		}
	}
</style>