<!-- src/routes/(auth)/register/+page.svelte -->
<script lang="ts">
	import { goto } from '$app/navigation';
	import { auth } from '$lib/stores/auth.svelte';
	import { CalyphantError } from '$lib/api/client';
	import Button from '$lib/components/ui/Button.svelte';
	import Input from '$lib/components/ui/Input.svelte';

	// ── Form state ─────────────────────────────────────────────
	let fullName  = $state('');
	let email     = $state('');
	let password  = $state('');
	let showPass  = $state(false);

	// ── Touched tracking ──────────────────────────────────────
	let _nameTouched    = $state(false);
	let emailTouched    = $state(false);
	let passwordTouched = $state(false);

	// ── Submission ────────────────────────────────────────────
	let isSubmitting = $state(false);
	let formError    = $state('');

	// ── Validation ────────────────────────────────────────────
	const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

	const emailError = $derived(
		emailTouched && !EMAIL_RE.test(email.trim())
			? 'Enter a valid email address'
			: ''
	);

	// Password rules
	interface Rule {
		label: string;
		test: (p: string) => boolean;
	}

	const RULES: Rule[] = [
		{ label: 'At least 8 characters',        test: p => p.length >= 8 },
		{ label: 'One uppercase letter (A–Z)',     test: p => /[A-Z]/.test(p) },
		{ label: 'One lowercase letter (a–z)',     test: p => /[a-z]/.test(p) },
		{ label: 'One number (0–9)',               test: p => /\d/.test(p) },
		{ label: 'One special character (!@#…)',   test: p => /[^A-Za-z0-9]/.test(p) },
	];

	const ruleResults = $derived(RULES.map(r => ({ ...r, passes: r.test(password) })));
	const passedCount = $derived(ruleResults.filter(r => r.passes).length);

	// 0–4 strength score for the meter
	const strength = $derived(
		passedCount <= 1 ? 0 :
		passedCount === 2 ? 1 :
		passedCount === 3 ? 2 :
		passedCount === 4 ? 3 : 4
	);

	const strengthLabel = $derived(
		['', 'Weak', 'Fair', 'Good', 'Strong'][strength] ?? ''
	);

	const strengthColor = $derived(
		['', 'var(--error)', 'var(--warning)', 'var(--info)', 'var(--success)'][strength] ?? ''
	);

	const passwordError = $derived(
		passwordTouched && passedCount < 4
			? 'Password doesn\'t meet all requirements'
			: ''
	);

	const canSubmit = $derived(
		EMAIL_RE.test(email.trim()) &&
		passedCount >= 4 &&
		!isSubmitting
	);

	// ── Submit ─────────────────────────────────────────────────
	async function handleSubmit(e: SubmitEvent) {
		e.preventDefault();
		_nameTouched    = true;
		emailTouched    = true;
		passwordTouched = true;

		if (!canSubmit) return;

		isSubmitting = true;
		formError    = '';

		try {
			// Register the account, then log in through the auth store
			// so tokens, user profile, and refresh scheduling are all handled
			const { register } = await import('$lib/api/auth');
			await register({
				email: email.trim(),
				password,
				full_name: fullName.trim() || undefined,
			});
			await auth.login({ email: email.trim(), password });
			await goto('/dashboard');
		} catch (err) {
			if (err instanceof CalyphantError && err.status === 409) {
				// Don't confirm email exists — still generic
				formError = 'Could not create account. Please check your details and try again.';
			} else {
				formError = 'Something went wrong. Please try again.';
			}
		} finally {
			isSubmitting = false;
		}
	}
</script>

<div class="register-card">
	<header class="form-header">
		<h1>Create account</h1>
		<p>Get started with your PostgreSQL workspace.</p>
	</header>

	{#if formError}
		<div class="form-error-banner" role="alert">
			<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>
			{formError}
		</div>
	{/if}

	<form onsubmit={handleSubmit} novalidate>
		<div class="fields">
			<!-- Name (optional) -->
			<Input
				type="text"
				label="Full name (optional)"
				placeholder="Your name"
				autocomplete="name"
				bind:value={fullName}
				onblur={() => (_nameTouched = true)}
			/>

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

			<!-- Password + strength -->
			<div class="pass-wrap">
				<div class="pass-label-row">
					<label for="reg-password" class="label">Password</label>
					{#if password.length > 0}
						<span class="strength-label" style="color: {strengthColor}">
							{strengthLabel}
						</span>
					{/if}
				</div>

				<div class="relative">
					<input
						id="reg-password"
						type={showPass ? 'text' : 'password'}
						placeholder="Create a password"
						autocomplete="new-password"
						class="input {passwordError ? 'input-error' : ''}"
						bind:value={password}
						onblur={() => (passwordTouched = true)}
					/>
					<button
						type="button"
						class="pass-toggle"
						onclick={() => (showPass = !showPass)}
						tabindex="-1"
						aria-label={showPass ? 'Hide password' : 'Show password'}
					>
						{#if showPass}
							<svg xmlns="http://www.w3.org/2000/svg" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94"/><path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19"/><line x1="1" y1="1" x2="23" y2="23"/></svg>
						{:else}
							<svg xmlns="http://www.w3.org/2000/svg" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>
						{/if}
					</button>
				</div>

				<!-- Strength meter -->
				{#if password.length > 0}
					<div class="strength-meter" role="progressbar" aria-valuenow={strength} aria-valuemin={0} aria-valuemax={4} aria-label="Password strength">
						{#each Array(4) as _, i (i)}
							<span
								class="strength-bar"
								style="background: {i < strength ? strengthColor : 'var(--border)'};
								       transition: background 250ms ease {i * 40}ms;"
							></span>
						{/each}
					</div>
				{/if}

				<!-- Rules checklist — show after first keystroke -->
				{#if password.length > 0}
					<ul class="rules-list" aria-label="Password requirements">
						{#each ruleResults as rule (rule.label)}
							<li class="rule-item" class:passes={rule.passes}>
								<span class="rule-icon" aria-hidden="true">
									{#if rule.passes}
										<svg xmlns="http://www.w3.org/2000/svg" width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>
									{:else}
										<svg xmlns="http://www.w3.org/2000/svg" width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/></svg>
									{/if}
								</span>
								{rule.label}
							</li>
						{/each}
					</ul>
				{/if}

				{#if passwordError && password.length === 0}
					<p class="field-error">{passwordError}</p>
				{/if}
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
			{isSubmitting ? 'Creating account…' : 'Create account'}
		</Button>
	</form>

	<p class="switch-link">
		Already have an account? <a href="/login">Sign in</a>
	</p>
</div>

<style>
	.register-card {
		width: 100%;
		max-width: 400px;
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

	/* Password section */
	.pass-wrap {
		display: flex;
		flex-direction: column;
		gap: 8px;
	}

	.pass-label-row {
		display: flex;
		align-items: center;
		justify-content: space-between;
	}

	.strength-label {
		font-size: 0.6875rem;
		font-weight: 600;
		letter-spacing: 0.04em;
		text-transform: uppercase;
		transition: color 250ms ease;
	}

	.relative {
		position: relative;
	}

	.pass-toggle {
		position: absolute;
		right: 10px;
		top: 50%;
		transform: translateY(-50%);
		background: none;
		border: none;
		padding: 2px;
		cursor: pointer;
		color: var(--text-muted);
		display: flex;
		align-items: center;
		transition: color 120ms ease;
		border-radius: var(--radius-xs);
	}

	.pass-toggle:hover { color: var(--text-secondary); }

	/* Strength meter bars */
	.strength-meter {
		display: flex;
		gap: 4px;
		height: 3px;
	}

	.strength-bar {
		flex: 1;
		border-radius: 999px;
	}

	/* Rules checklist */
	.rules-list {
		list-style: none;
		padding: 0;
		margin: 0;
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 5px 8px;
	}

	.rule-item {
		display: flex;
		align-items: center;
		gap: 5px;
		font-size: 0.6875rem;
		color: var(--text-muted);
		transition: color 200ms ease;
		line-height: 1.3;
	}

	.rule-item.passes {
		color: var(--success);
	}

	.rule-icon {
		flex-shrink: 0;
		display: flex;
		align-items: center;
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
