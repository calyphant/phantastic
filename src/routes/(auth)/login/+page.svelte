<!-- src/routes/(auth)/login/+page.svelte -->
<script lang="ts">
	import { goto } from '$app/navigation';
	import { page } from '$app/stores';
	import { auth } from '$lib/stores/auth.svelte';
	import { CalyphantError } from '$lib/api/client';
	import Button from '$lib/components/ui/Button.svelte';
	import Input from '$lib/components/ui/Input.svelte';
	import Spinner from '$lib/components/ui/Spinner.svelte';


	// ── Form state ─────────────────────────────────────────────
	let email    = $state('');
	let password = $state('');
	let showPass = $state(false);

	// ── Touched tracking (validate on blur, not on submit) ────
	let emailTouched    = $state(false);
	let passwordTouched = $state(false);

	// ── Submission state ──────────────────────────────────────
	let isSubmitting = $state(false);
	// Generic — never tells user which field is wrong
	let formError    = $state('');

	// ── Redirect target ───────────────────────────────────────
	const redirectTo = $derived(
		$page.url.searchParams.get('redirect') ?? '/dashboard'
	);

	// ── Validation ────────────────────────────────────────────
	const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

	const emailError = $derived(
		emailTouched && !EMAIL_RE.test(email.trim())
			? 'Enter a valid email address'
			: ''
	);

	const passwordError = $derived(
		passwordTouched && password.length === 0
			? 'Password is required'
			: ''
	);

	const canSubmit = $derived(
		EMAIL_RE.test(email.trim()) &&
		password.length > 0 &&
		!isSubmitting
	);

	// ── Submit ─────────────────────────────────────────────────
	async function handleSubmit(e: SubmitEvent) {
		e.preventDefault();

		// Mark all touched so errors show
		emailTouched    = true;
		passwordTouched = true;

		if (!canSubmit) return;

		isSubmitting = true;
		formError    = '';

		try {
			await auth.login({ email: email.trim(), password });
			// Navigate to redirect target (or dashboard)
			await goto(redirectTo);
		} catch (err) {
			if (err instanceof CalyphantError && err.status === 401) {
				// Generic message regardless of whether it's wrong email or wrong password.
				// Avoids user enumeration attacks.
				formError = 'Incorrect email or password. Please try again.';
			} else {
				formError = 'Something went wrong. Please try again.';
			}
		} finally {
			isSubmitting = false;
		}
	}
</script>

<div class="login-card">
	<header class="form-header">
		<h1>Sign in</h1>
		<p>Welcome back. Enter your credentials to continue.</p>
	</header>

	<!-- Generic form-level error -->
	{#if formError}
		<div class="form-error-banner" role="alert">
			<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>
			{formError}
		</div>
	{/if}

	<form onsubmit={handleSubmit} novalidate>
		<div class="fields">
			<!-- Email -->
			<Input
				type="email"
				label="Email"
				placeholder="you@example.com"
				autocomplete="email"
				bind:value={email}
				error={emailError}
				onblur={() => (emailTouched = true)}
			/>

			<!-- Password -->
			<div class="password-field">
				<Input
					type={showPass ? 'text' : 'password'}
					label="Password"
					placeholder="••••••••"
					autocomplete="current-password"
					bind:value={password}
					error={passwordError}
					onblur={() => (passwordTouched = true)}
				>
					{#snippet trailing()}
						<button
							type="button"
							class="pass-toggle"
							onclick={() => (showPass = !showPass)}
							tabindex="-1"
							aria-label={showPass ? 'Hide password' : 'Show password'}
						>
							{#if showPass}
								<!-- Eye-off -->
								<svg xmlns="http://www.w3.org/2000/svg" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94"/><path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19"/><line x1="1" y1="1" x2="23" y2="23"/></svg>
							{:else}
								<!-- Eye -->
								<svg xmlns="http://www.w3.org/2000/svg" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>
							{/if}
						</button>
					{/snippet}
				</Input>

				<div class="forgot-row">
					<a href="/forgot-password" class="forgot-link">Forgot password?</a>
				</div>
			</div>
		</div>

		<Button
			type="submit"
			variant="primary"
			size="lg"
			loading={isSubmitting}
			disabled={!canSubmit}
			class="submit-btn"
		>
			{#if isSubmitting}
				<Spinner size="sm" />
				Signing in…
			{:else}
				Sign in
			{/if}
		</Button>
	</form>

	<p class="switch-link">
		Don't have an account? <a href="/register">Create one</a>
	</p>
</div>

<style>
	.login-card {
		width: 100%;
		max-width: 380px;
		display: flex;
		flex-direction: column;
		gap: 24px;
		animation: fade-in-up 300ms var(--ease-out) both;
	}

	.form-header h1 {
		font-size: 1.5rem;
		font-weight: 700;
		letter-spacing: -0.03em;
		margin: 0 0 6px;
	}

	.form-header p {
		font-size: 0.8125rem;
		color: var(--text-muted);
		margin: 0;
	}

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
		animation: fade-in-down 200ms var(--ease-out);
	}

	form {
		display: flex;
		flex-direction: column;
		gap: 20px;
	}

	.fields {
		display: flex;
		flex-direction: column;
		gap: 14px;
	}

	.password-field {
		display: flex;
		flex-direction: column;
		gap: 6px;
	}

	.forgot-row {
		display: flex;
		justify-content: flex-end;
	}

	.forgot-link {
		font-size: 0.75rem;
		color: var(--text-muted);
		text-decoration: none;
		transition: color 120ms ease;
	}

	.forgot-link:hover {
		color: var(--brand);
		text-decoration: none;
	}

	.pass-toggle {
		background: none;
		border: none;
		padding: 2px;
		cursor: pointer;
		color: var(--text-muted);
		display: flex;
		align-items: center;
		justify-content: center;
		transition: color 120ms ease;
		border-radius: var(--radius-xs);
	}

	.pass-toggle:hover {
		color: var(--text-secondary);
	}

	:global(.submit-btn) {
		width: 100%;
	}

	.switch-link {
		font-size: 0.8125rem;
		color: var(--text-muted);
		text-align: center;
		margin: 0;
	}

	.switch-link a {
		color: var(--brand);
		font-weight: 500;
	}
</style>
