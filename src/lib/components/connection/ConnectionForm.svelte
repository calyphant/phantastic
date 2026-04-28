<!-- src/lib/components/connection/ConnectionForm.svelte -->
<script lang="ts">
	import { untrack } from 'svelte';
	import { testConnection, createConnection } from '$lib/api/connections';
	import type { TestConnectionResponse, CreateConnectionInput } from '$lib/api/connections';
	import { CalyphantError } from '$lib/api/client';
	import Button from '$lib/components/ui/Button.svelte';
	import Input from '$lib/components/ui/Input.svelte';
	import ConnectionTestResult from './ConnectionTestResult.svelte';

	interface Props {
		onSuccess?: (connectionId: string) => void;
		defaultUrl?: string;
	}

	let { onSuccess, defaultUrl = '' }: Props = $props();

	// ── Form state ──────────────────────────────────────────────────
	// untrack() ensures we only capture the initial prop value without
	// creating a reactive dependency — intentional one-time initialisation.
	let url        = $state(untrack(() => defaultUrl));
	let name       = $state('');
	let keepAlive  = $state(true);

	let urlTouched  = $state(false);
	let nameTouched = $state(false);

	// ── Testing state ───────────────────────────────────────────────
	let isTesting    = $state(false);
	let testResult   = $state<TestConnectionResponse | null>(null);
	let testError    = $state('');

	// ── Saving state ────────────────────────────────────────────────
	let isSaving  = $state(false);
	let saveError = $state('');

	// ── URL examples (for placeholder cycling) ──────────────────────
	const examples = [
		'postgres://user:pass@host:5432/dbname',
		'postgresql://user:pass@db.neon.tech/mydb?sslmode=require',
		'postgres://postgres:secret@localhost:5432/myapp',
	];
	let exampleIdx = $state(0);
	let placeholder = $state(examples[0]);

	// ── Validation ──────────────────────────────────────────────────
	const urlError = $derived(
		urlTouched && !url.trim().startsWith('postgres')
			? 'Must be a valid PostgreSQL connection URL (postgres:// or postgresql://)'
			: ''
	);

	const nameError = $derived(
		nameTouched && name.trim().length === 0
			? 'Connection name is required'
			: ''
	);

	const canTest = $derived(
		url.trim().startsWith('postgres') && !isTesting && !isSaving
	);

	const canSave = $derived(
		testResult?.success === true &&
		name.trim().length > 0 &&
		!isTesting &&
		!isSaving
	);

	// Auto-suggest name from URL host when test succeeds
	$effect(() => {
		if (testResult?.success && testResult.host && !name) {
			const host = testResult.host.split('.')[0];
			const db   = testResult.database ?? '';
			name = db ? `${host}/${db}` : host;
		}
	});

	// ── Handlers ────────────────────────────────────────────────────
	async function handleTest() {
		urlTouched = true;
		if (!canTest) return;

		isTesting  = true;
		testResult = null;
		testError  = '';
		saveError  = '';

		try {
			testResult = await testConnection({ url: url.trim() });
		} catch (err) {
			testError = err instanceof CalyphantError
				? err.message
				: 'Connection test failed. Check your URL and try again.';
		} finally {
			isTesting = false;
		}
	}

	async function handleSave() {
		urlTouched  = true;
		nameTouched = true;
		if (!canSave) return;

		isSaving  = true;
		saveError = '';

		try {
			const input: CreateConnectionInput = {
				url:  url.trim(),
				name: name.trim(),
				keep_alive_enabled: keepAlive,
			};
			const conn = await createConnection(input);
			onSuccess?.(conn.id);
		} catch (err) {
			saveError = err instanceof CalyphantError
				? err.message
				: 'Failed to save connection. Please try again.';
		} finally {
			isSaving = false;
		}
	}

	function handleUrlKeydown(e: KeyboardEvent) {
		if (e.key === 'Enter') handleTest();
	}

	function cyclePlaceholder() {
		exampleIdx  = (exampleIdx + 1) % examples.length;
		placeholder = examples[exampleIdx];
	}
</script>

<div class="conn-form">
	<!-- URL field -->
	<div class="url-field">
		<div class="url-label-row">
			<label for="conn-url" class="label">Connection URL</label>
			<button
				type="button"
				class="example-btn"
				onclick={cyclePlaceholder}
				title="Cycle through URL examples"
				aria-label="Show next example URL"
				tabindex="-1"
			>
				see example ↻
			</button>
		</div>

		<div class="url-input-wrap">
			<span class="url-prefix-icon" aria-hidden="true">
				<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24"
					fill="none" stroke="currentColor" stroke-width="2"
					stroke-linecap="round" stroke-linejoin="round">
					<ellipse cx="12" cy="5" rx="9" ry="3"/>
					<path d="M3 5v14a9 3 0 0 0 18 0V5"/>
					<path d="M3 12a9 3 0 0 0 18 0"/>
				</svg>
			</span>
			<input
				id="conn-url"
				type="text"
				class="input url-input {urlError ? 'input-error' : ''}"
				{placeholder}
				autocomplete="off"
				autocorrect="off"
				autocapitalize="off"
				spellcheck="false"
				bind:value={url}
				onblur={() => (urlTouched = true)}
				onkeydown={handleUrlKeydown}
			/>
			<!-- Inline test button -->
			<Button
				variant="secondary"
				size="sm"
				loading={isTesting}
				disabled={!canTest}
				onclick={handleTest}
				class="url-test-btn"
			>
				{isTesting ? 'Testing…' : 'Test'}
			</Button>
		</div>

		{#if urlError}
			<p class="field-error flex items-center gap-1">
				<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24"
					fill="none" stroke="currentColor" stroke-width="2.5"
					stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
					<circle cx="12" cy="12" r="10"/>
					<line x1="12" y1="8" x2="12" y2="12"/>
					<line x1="12" y1="16" x2="12.01" y2="16"/>
				</svg>
				{urlError}
			</p>
		{/if}

		{#if testError}
			<p class="field-error flex items-center gap-1">
				<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24"
					fill="none" stroke="currentColor" stroke-width="2.5"
					stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
					<circle cx="12" cy="12" r="10"/>
					<line x1="12" y1="8" x2="12" y2="12"/>
					<line x1="12" y1="16" x2="12.01" y2="16"/>
				</svg>
				{testError}
			</p>
		{/if}
	</div>

	<!-- Test result panel -->
	{#if testResult}
		<ConnectionTestResult result={testResult} />
	{/if}

	<!-- Name + options — only shown after successful test -->
	{#if testResult?.success}
		<div class="save-section animate-fade-in-up">
			<div class="save-divider">
				<span>Save connection</span>
			</div>

			<Input
				label="Connection name"
				placeholder="e.g. Production DB"
				bind:value={name}
				error={nameError}
				onblur={() => (nameTouched = true)}
			/>

			<!-- Keep-alive toggle -->
			<div class="keep-alive-row">
				<label for="keep-alive-toggle" class="keep-alive-info">
					<span class="keep-alive-label">Keep alive</span>
					<span class="keep-alive-hint">
						Periodically pings sleeping databases (Neon, Render, etc.) to keep them warm
					</span>
				</label>
				<button
					id="keep-alive-toggle"
					type="button"
					role="switch"
					aria-checked={keepAlive}
					aria-label="Toggle keep-alive pinging"
					class="toggle-btn"
					class:active={keepAlive}
					onclick={() => (keepAlive = !keepAlive)}
				>
					<span class="toggle-thumb" class:active={keepAlive}></span>
				</button>
			</div>

			{#if saveError}
				<div class="form-error-banner" role="alert">
					<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24"
						fill="none" stroke="currentColor" stroke-width="2.5"
						stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
						<circle cx="12" cy="12" r="10"/>
						<line x1="12" y1="8" x2="12" y2="12"/>
						<line x1="12" y1="16" x2="12.01" y2="16"/>
					</svg>
					{saveError}
				</div>
			{/if}

			<Button
				variant="primary"
				size="lg"
				loading={isSaving}
				disabled={!canSave}
				onclick={handleSave}
				class="save-btn"
			>
				{isSaving ? 'Saving…' : 'Save Connection'}
			</Button>
		</div>
	{/if}

	<!-- Idle hint -->
	{#if !testResult && !isTesting}
		<p class="idle-hint">
			Paste a PostgreSQL connection URL and click <strong>Test</strong> to verify it before saving.
			Your URL is never stored until you explicitly save it.
		</p>
	{/if}
</div>

<style>
	.conn-form {
		display: flex;
		flex-direction: column;
		gap: 20px;
	}

	/* ── URL field ── */
	.url-field {
		display: flex;
		flex-direction: column;
		gap: 6px;
	}

	.url-label-row {
		display: flex;
		align-items: center;
		justify-content: space-between;
	}

	.label {
		display: flex;
		align-items: center;
		font-size: 0.75rem;
		font-weight: 500;
		color: var(--text-secondary);
		letter-spacing: 0.01em;
		margin-bottom: 0;
	}

	.example-btn {
		background: none;
		border: none;
		font-size: 0.6875rem;
		color: var(--brand);
		cursor: pointer;
		padding: 0;
		font-family: var(--font-mono);
		transition: opacity 120ms ease;
	}
	.example-btn:hover { opacity: 0.7; }

	.url-input-wrap {
		display: flex;
		align-items: center;
		gap: 8px;
		position: relative;
	}

	.url-prefix-icon {
		position: absolute;
		left: 11px;
		color: var(--text-muted);
		display: flex;
		align-items: center;
		pointer-events: none;
		z-index: 1;
	}

	.url-input {
		flex: 1;
		padding-left: 34px;
		font-family: var(--font-mono);
		font-size: 0.8125rem;
	}

	:global(.url-test-btn) {
		flex-shrink: 0;
	}

	/* ── Save section ── */
	.save-section {
		display: flex;
		flex-direction: column;
		gap: 14px;
	}

	.save-divider {
		display: flex;
		align-items: center;
		gap: 10px;
		font-size: 0.6875rem;
		font-weight: 600;
		letter-spacing: 0.06em;
		text-transform: uppercase;
		color: var(--text-muted);
	}

	.save-divider::before,
	.save-divider::after {
		content: '';
		flex: 1;
		height: 1px;
		background: var(--border);
	}

	/* ── Keep-alive toggle ── */
	.keep-alive-row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
		padding: 12px 14px;
		background: var(--surface-subtle);
		border: 1px solid var(--border);
		border-radius: var(--radius-md);
	}

	.keep-alive-info {
		display: flex;
		flex-direction: column;
		gap: 2px;
		min-width: 0;
		cursor: pointer;
	}

	.keep-alive-label {
		font-size: 0.8125rem;
		font-weight: 500;
		color: var(--text-primary);
	}

	.keep-alive-hint {
		font-size: 0.6875rem;
		color: var(--text-muted);
		line-height: 1.4;
	}

	/* Toggle switch */
	.toggle-btn {
		flex-shrink: 0;
		width: 36px;
		height: 20px;
		border-radius: 999px;
		background: var(--border-strong);
		border: none;
		cursor: pointer;
		position: relative;
		transition: background 200ms ease;
		padding: 0;
	}

	.toggle-btn.active {
		background: var(--brand);
	}

	.toggle-thumb {
		position: absolute;
		top: 2px;
		left: 2px;
		width: 16px;
		height: 16px;
		border-radius: 50%;
		background: white;
		box-shadow: 0 1px 3px rgba(0,0,0,0.2);
		transition: transform 200ms var(--ease-out);
	}

	.toggle-thumb.active {
		transform: translateX(16px);
	}

	/* ── Error banner ── */
	.form-error-banner {
		display: flex;
		align-items: center;
		gap: 8px;
		padding: 10px 14px;
		background: var(--error-subtle);
		border: 1px solid color-mix(in srgb, var(--error) 30%, transparent);
		border-radius: var(--radius-md);
		font-size: 0.8125rem;
		color: var(--error);
	}

	:global(.save-btn) { width: 100%; }

	/* ── Idle hint ── */
	.idle-hint {
		font-size: 0.75rem;
		color: var(--text-muted);
		line-height: 1.6;
		margin: 0;
		padding: 12px 14px;
		background: var(--surface-subtle);
		border: 1px solid var(--border);
		border-radius: var(--radius-md);
		border-left: 3px solid var(--brand);
	}

	.idle-hint strong {
		color: var(--text-secondary);
		font-weight: 500;
	}
</style>
