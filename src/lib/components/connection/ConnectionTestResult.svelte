<!-- src/lib/components/connection/ConnectionTestResult.svelte -->
<script lang="ts">
	import type { TestConnectionResponse } from '$lib/api/connections';

	interface Props {
		result: TestConnectionResponse;
	}

	let { result }: Props = $props();

	// Cloud provider display names
	const providerNames: Record<string, string> = {
		neon:             'Neon',
		supabase:         'Supabase',
		railway:          'Railway',
		render:           'Render',
		aws_rds:          'AWS RDS',
		google_cloud_sql: 'Google Cloud SQL',
		azure:            'Azure',
		local:            'Local',
		unknown:          'Self-hosted',
	};

	const providerIcons: Record<string, string> = {
		neon:             '🟢',
		supabase:         '⚡',
		railway:          '🚂',
		render:           '🔷',
		aws_rds:          '☁️',
		google_cloud_sql: '🔵',
		azure:            '☁️',
		local:            '💻',
		unknown:          '🔌',
	};

	// Capability pills to highlight
	interface Cap { label: string; active: boolean; note?: string }
	const capabilities = $derived<Cap[]>([
		{ label: 'pgvector',           active: result.capabilities?.has_pgvector ?? false,           note: 'AI / vector search' },
		{ label: 'PostGIS',            active: result.capabilities?.has_postgis ?? false,            note: 'Geospatial' },
		{ label: 'pg_trgm',           active: result.capabilities?.has_pg_trgm ?? false,           note: 'Fuzzy search' },
		{ label: 'uuid-ossp',          active: result.capabilities?.has_uuid_ossp ?? false,          note: 'UUID gen' },
		{ label: 'pg_stat_statements', active: result.capabilities?.has_pg_stat_statements ?? false, note: 'Query stats' },
	]);

	const activeCapabilities = $derived(capabilities.filter(c => c.active));

	// Privilege warnings
	const warnings = $derived(
		result.capabilities?.privileges?.privilege_warnings ?? []
	);
	const role = $derived(
		result.capabilities?.privileges?.current_role ?? null
	);

	const pgMajor = $derived(() => {
		const v = result.pg_version ?? '';
		const match = v.match(/(\d+)\./);
		return match ? match[1] : v;
	});
</script>

<div class="test-result" class:success={result.success} class:failure={!result.success}>
	<!-- Status header -->
	<div class="result-header">
		<span class="result-status-icon" aria-hidden="true">
			{#if result.success}
				<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24"
					fill="none" stroke="currentColor" stroke-width="2.5"
					stroke-linecap="round" stroke-linejoin="round">
					<polyline points="20 6 9 17 4 12"/>
				</svg>
			{:else}
				<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24"
					fill="none" stroke="currentColor" stroke-width="2.5"
					stroke-linecap="round" stroke-linejoin="round">
					<line x1="18" y1="6" x2="6" y2="18"/>
					<line x1="6" y1="6" x2="18" y2="18"/>
				</svg>
			{/if}
		</span>
		<div class="result-status-text">
			<span class="result-status-label">
				{result.success ? 'Connection successful' : 'Connection failed'}
			</span>
			{#if result.success && result.host}
				<span class="result-status-sub">
					{result.host}:{result.pg_version ? ` · PostgreSQL ${pgMajor()}` : ''}
				</span>
			{/if}
		</div>

		{#if result.success && result.cloud_provider}
			<span class="provider-pill">
				<span aria-hidden="true">{providerIcons[result.cloud_provider] ?? '🔌'}</span>
				{providerNames[result.cloud_provider] ?? result.cloud_provider}
			</span>
		{/if}
	</div>

	<!-- Error message -->
	{#if !result.success && result.error}
		<div class="result-error">
			<span class="mono-error">{result.error}</span>
		</div>
	{/if}

	<!-- Sleeping notice -->
	{#if result.success && result.was_sleeping}
		<div class="sleeping-notice">
			<svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24"
				fill="none" stroke="currentColor" stroke-width="2"
				stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
				<path d="M21 12.79A9 9 0 1 1 11.21 3a7 7 0 0 0 9.79 9.79z"/>
			</svg>
			Database was sleeping — it woke up to respond. Consider enabling keep-alive.
		</div>
	{/if}

	<!-- Connection details grid -->
	{#if result.success}
		<div class="result-grid">
			{#if result.database}
				<div class="result-item">
					<span class="result-item-label">Database</span>
					<span class="result-item-value mono">{result.database}</span>
				</div>
			{/if}
			{#if result.port}
				<div class="result-item">
					<span class="result-item-label">Port</span>
					<span class="result-item-value mono">{result.port}</span>
				</div>
			{/if}
			{#if result.pg_version}
				<div class="result-item">
					<span class="result-item-label">PostgreSQL</span>
					<span class="result-item-value">{result.pg_version}</span>
				</div>
			{/if}
			{#if role}
				<div class="result-item">
					<span class="result-item-label">Role</span>
					<span class="result-item-value mono">{role}</span>
				</div>
			{/if}
		</div>

		<!-- Capabilities -->
		{#if activeCapabilities.length > 0}
			<div class="caps-section">
				<span class="caps-label">Extensions detected</span>
				<div class="caps-list">
					{#each activeCapabilities as cap (cap.label)}
						<span class="cap-pill" title={cap.note}>
							<span class="cap-dot"></span>
							{cap.label}
						</span>
					{/each}
				</div>
			</div>
		{/if}

		<!-- Privilege warnings -->
		{#if warnings.length > 0}
			<div class="warnings-section">
				{#each warnings as w (w)}
					<div class="warning-row">
						<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24"
							fill="none" stroke="currentColor" stroke-width="2.5"
							stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
							<path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/>
							<line x1="12" y1="9" x2="12" y2="13"/>
							<line x1="12" y1="17" x2="12.01" y2="17"/>
						</svg>
						{w}
					</div>
				{/each}
			</div>
		{/if}
	{/if}
</div>

<style>
	.test-result {
		border-radius: var(--radius-lg);
		border: 1px solid var(--border);
		overflow: hidden;
		animation: fade-in-up 200ms var(--ease-out);
	}

	.test-result.success {
		border-color: color-mix(in srgb, var(--success) 35%, transparent);
		background: color-mix(in srgb, var(--success) 4%, var(--surface));
	}

	.test-result.failure {
		border-color: color-mix(in srgb, var(--error) 35%, transparent);
		background: color-mix(in srgb, var(--error) 4%, var(--surface));
	}

	/* ── Header ── */
	.result-header {
		display: flex;
		align-items: center;
		gap: 10px;
		padding: 12px 14px;
	}

	.result-status-icon {
		flex-shrink: 0;
		width: 28px;
		height: 28px;
		border-radius: 50%;
		display: flex;
		align-items: center;
		justify-content: center;
	}

	.success .result-status-icon {
		background: var(--success-subtle);
		color: var(--success);
	}

	.failure .result-status-icon {
		background: var(--error-subtle);
		color: var(--error);
	}

	.result-status-text {
		flex: 1;
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: 2px;
	}

	.result-status-label {
		font-size: 0.875rem;
		font-weight: 600;
		color: var(--text-primary);
	}

	.result-status-sub {
		font-size: 0.6875rem;
		color: var(--text-muted);
		font-family: var(--font-mono);
	}

	.provider-pill {
		flex-shrink: 0;
		display: inline-flex;
		align-items: center;
		gap: 5px;
		padding: 3px 9px;
		background: var(--surface);
		border: 1px solid var(--border);
		border-radius: 999px;
		font-size: 0.6875rem;
		font-weight: 500;
		color: var(--text-secondary);
	}

	/* ── Error ── */
	.result-error {
		padding: 10px 14px;
		border-top: 1px solid color-mix(in srgb, var(--error) 20%, transparent);
	}

	.mono-error {
		font-family: var(--font-mono);
		font-size: 0.75rem;
		color: var(--error);
		white-space: pre-wrap;
		word-break: break-all;
	}

	/* ── Sleeping ── */
	.sleeping-notice {
		display: flex;
		align-items: center;
		gap: 6px;
		padding: 8px 14px;
		border-top: 1px solid color-mix(in srgb, var(--warning) 25%, transparent);
		background: color-mix(in srgb, var(--warning) 6%, transparent);
		font-size: 0.75rem;
		color: var(--warning);
	}

	/* ── Details grid ── */
	.result-grid {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(140px, 1fr));
		gap: 1px;
		background: var(--border);
		border-top: 1px solid var(--border);
	}

	.result-item {
		display: flex;
		flex-direction: column;
		gap: 2px;
		padding: 10px 14px;
		background: color-mix(in srgb, var(--success) 3%, var(--surface));
	}

	.failure .result-item {
		background: color-mix(in srgb, var(--error) 3%, var(--surface));
	}

	.result-item-label {
		font-size: 0.625rem;
		font-weight: 600;
		letter-spacing: 0.07em;
		text-transform: uppercase;
		color: var(--text-muted);
	}

	.result-item-value {
		font-size: 0.8125rem;
		color: var(--text-primary);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.mono { font-family: var(--font-mono); }

	/* ── Capabilities ── */
	.caps-section {
		display: flex;
		align-items: center;
		gap: 8px;
		padding: 10px 14px;
		border-top: 1px solid var(--border);
		flex-wrap: wrap;
	}

	.caps-label {
		font-size: 0.6875rem;
		font-weight: 600;
		letter-spacing: 0.04em;
		color: var(--text-muted);
		text-transform: uppercase;
		flex-shrink: 0;
	}

	.caps-list {
		display: flex;
		gap: 6px;
		flex-wrap: wrap;
	}

	.cap-pill {
		display: inline-flex;
		align-items: center;
		gap: 5px;
		padding: 2px 8px;
		background: var(--brand-subtle);
		border: 1px solid color-mix(in srgb, var(--brand) 25%, transparent);
		border-radius: 999px;
		font-size: 0.625rem;
		font-weight: 600;
		color: var(--brand);
		font-family: var(--font-mono);
		letter-spacing: 0.02em;
	}

	.cap-dot {
		width: 5px;
		height: 5px;
		border-radius: 50%;
		background: var(--brand);
		flex-shrink: 0;
	}

	/* ── Warnings ── */
	.warnings-section {
		display: flex;
		flex-direction: column;
		gap: 4px;
		padding: 10px 14px;
		border-top: 1px solid color-mix(in srgb, var(--warning) 25%, transparent);
	}

	.warning-row {
		display: flex;
		align-items: flex-start;
		gap: 6px;
		font-size: 0.75rem;
		color: var(--warning);
		line-height: 1.4;
	}

	.warning-row svg {
		flex-shrink: 0;
		margin-top: 1px;
	}
</style>
