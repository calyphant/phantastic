<!-- src/routes/(auth)/reset-password/+page.svelte -->
<script lang="ts">
	import { goto } from '$app/navigation';
	import { page } from '$app/stores';
	import { resetPassword } from '$lib/api/auth';
	import { CalyphantError } from '$lib/api/client';
	import Button from '$lib/components/ui/Button.svelte';
	import Input from '$lib/components/ui/Input.svelte';

	// Token comes from query param: /reset-password?token=xxx
	const token = $derived($page.url.searchParams.get('token') ?? '');

	let password     = $state('');
	let confirm      = $state('');
	let showPass     = $state(false);
	let showConfirm  = $state(false);

	let passTouched    = $state(false);
	let confirmTouched = $state(false);

	let isSubmitting = $state(false);
	let formError    = $state('');
	let success      = $state(false);

	// ── Password rules (same as register) ─────────────────────
	interface Rule { label: string; test: (p: string) => boolean; }

	const RULES: Rule[] = [
		{ label: 'At least 8 characters',        test: p => p.length >= 8 },
		{ label: 'One uppercase letter',          test: p => /[A-Z]/.test(p) },
		{ label: 'One lowercase letter',          test: p => /[a-z]/.test(p) },
		{ label: 'One number',                    test: p => /\d/.test(p) },
		{ label: 'One special character',         test: p => /[^A-Za-z0-9]/.test(p) },
	];

	const ruleResults  = $derived(RULES.map(r => ({ ...r, passes: r.test(password) })));
	const passedCount  = $derived(ruleResults.filter(r => r.passes).length);

	const strength = $derived(
		passedCount <= 1 ? 0 : passedCount === 2 ? 1 : passedCount === 3 ? 2 : passedCount === 4 ? 3 : 4
	);

	const strengthLabel = $derived(['', 'Weak', 'Fair', 'Good', 'Strong'][strength] ?? '');
	const strengthColor = $derived(
		['', 'var(--error)', 'var(--warning)', 'var(--info)', 'var(--success)'][strength] ?? ''
	);

	const passwordError = $derived(
		passTouched && passedCount < 4 ? 'Password doesn\'t meet all requirements' : ''
	);

	const confirmError = $derived(
		confirmTouched && confirm !== password ? 'Passwords do not match' : ''
	);

	const canSubmit = $derived(
		token.length > 0 &&
		passedCount >= 4 &&
		password === confirm &&
		!isSubmitting
	);

	async function handleSubmit(e: SubmitEvent) {
		e.preventDefault();
		passTouched    = true;
		confirmTouched = true;
		if (!canSubmit) return;

		isSubmitting = true;
		formError    = '';

		try {
			await resetPassword({ token, new_password: password });
			success = true;
			
			// Automatically redirect to the login page after 2.5 seconds
			setTimeout(() => {
				goto('/login');
			}, 2500);

		} catch (err) {
			if (err instanceof CalyphantError && err.status === 400) {
				formError = 'This reset link has expired or is invalid. Please request a new one.';
			} else {
				formError = 'Something went wrong. Please try again.';
			}
		} finally {
			isSubmitting = false;
		}
	}
</script>

<div class="reset-card">
	{#if !token}
		<!-- No token in URL -->
		<div class="invalid-state">
			<span class="invalid-icon" aria-hidden="true">
				<svg xmlns="http://www.w3.org/2000/svg" width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>
			</span>
			<h1>Invalid link</h1>
			<p>This password reset link is missing or malformed.</p>
			<a href="/forgot-password" class="btn btn-primary btn-lg" style="text-align:center;">Request a new link</a>
		</div>

	{:else if success}
		<!-- Success -->
		<div class="success-state animate-fade-in-up">
			<span class="success-icon" aria-hidden="true">
				<svg xmlns="http://www.w3.org/2000/svg" width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>
			</span>
			<h1>Password updated</h1>
			<p>Your password has been changed. Redirecting you to sign in...</p>
			<Button variant="primary" size="lg" onclick={() => goto('/login')} class="submit-btn">
				Sign in now
			</Button>
		</div>

	{:else}
		<!-- Form -->
		<header class="form-header">
			<h1>New password</h1>
			<p>Choose a strong password for your account.</p>
		</header>

		{#if formError}
			<div class="form-error-banner" role="alert">
				<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>
				{formError}
			</div>
		{/if}

		<form onsubmit={handleSubmit} novalidate>
			<div class="fields">
				<!-- New password -->
				<div class="pass-wrap">
					<div class="pass-label-row">
						<label for="new-password" class="label">New password</label>
						{#if password.length > 0}
							<span class="strength-label" style="color: {strengthColor}">{strengthLabel}</span>
						{/if}
					</div>

					<div class="relative">
						<input
							id="new-password"
							type={showPass ? 'text' : 'password'}
							placeholder="Create a password"
							autocomplete="new-password"
							class="input {passwordError ? 'input-error' : ''}"
							bind:value={password}
							onblur={() => (passTouched = true)}
						/>
						<button type="button" class="pass-toggle" onclick={() => (showPass = !showPass)} tabindex="-1" aria-label="Toggle password visibility">
							{#if showPass}
								<svg xmlns="http://www.w3.org/2000/svg" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94"/><path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19"/><line x1="1" y1="1" x2="23" y2="23"/></svg>
							{:else}
								<svg xmlns="http://www.w3.org/2000/svg" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>
							{/if}
						</button>
					</div>

					{#if password.length > 0}
						<div class="strength-meter" role="progressbar" aria-valuenow={strength} aria-valuemin={0} aria-valuemax={4}>
							{#each Array(4) as _, i (i)}
								<span class="strength-bar" style="background: {i < strength ? strengthColor : 'var(--border)'}; transition: background 250ms ease {i * 40}ms;"></span>
							{/each}
						</div>

						<ul class="rules-list">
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

				<!-- Confirm password -->
				<Input
					type={showConfirm ? 'text' : 'password'}
					label="Confirm password"
					placeholder="Repeat your password"
					autocomplete="new-password"
					bind:value={confirm}
					error={confirmError}
					onblur={() => (confirmTouched = true)}
				>
					{#snippet trailing()}
						<button type="button" class="pass-toggle" onclick={() => (showConfirm = !showConfirm)} tabindex="-1" aria-label="Toggle">
							{#if showConfirm}
								<svg xmlns="http://www.w3.org/2000/svg" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94"/><path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19"/><line x1="1" y1="1" x2="23" y2="23"/></svg>
							{:else}
								<svg xmlns="http://www.w3.org/2000/svg" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>
							{/if}
						</button>
					{/snippet}
				</Input>
			</div>

			<Button type="submit" variant="primary" size="lg" loading={isSubmitting} disabled={!canSubmit} class="submit-btn">
				{isSubmitting ? 'Updating…' : 'Update password'}
			</Button>
		</form>
	{/if}
</div>

<style>
	.reset-card {
		width: 100%;
		max-width: 400px;
		display: flex;
		flex-direction: column;
		gap: 24px;
		animation: fade-in-up 300ms var(--ease-out) both;
	}

	.form-header h1 { font-size: 1.5rem; font-weight: 700; letter-spacing: -0.03em; margin: 0 0 6px; }
	.form-header p  { font-size: 0.8125rem; color: var(--text-muted); margin: 0; }

	.form-error-banner {
		display: flex; align-items: center; gap: 8px;
		padding: 10px 14px;
		background: var(--error-subtle);
		border: 1px solid color-mix(in srgb, var(--error) 30%, transparent);
		border-radius: var(--radius-md);
		font-size: 0.8125rem; color: var(--error);
		animation: fade-in-down 200ms var(--ease-out);
	}

	form { display: flex; flex-direction: column; gap: 20px; }
	.fields { display: flex; flex-direction: column; gap: 14px; }

	.pass-wrap { display: flex; flex-direction: column; gap: 8px; }
	.pass-label-row { display: flex; align-items: center; justify-content: space-between; }

	.strength-label {
		font-size: 0.6875rem; font-weight: 600;
		letter-spacing: 0.04em; text-transform: uppercase;
		transition: color 250ms ease;
	}

	.relative { position: relative; }

	.pass-toggle {
		position: absolute; right: 10px; top: 50%; transform: translateY(-50%);
		background: none; border: none; padding: 2px; cursor: pointer;
		color: var(--text-muted); display: flex; align-items: center;
		transition: color 120ms ease; border-radius: var(--radius-xs);
	}
	.pass-toggle:hover { color: var(--text-secondary); }

	.strength-meter { display: flex; gap: 4px; height: 3px; }
	.strength-bar { flex: 1; border-radius: 999px; }

	.rules-list { list-style: none; padding: 0; margin: 0; display: grid; grid-template-columns: 1fr 1fr; gap: 5px 8px; }
	.rule-item { display: flex; align-items: center; gap: 5px; font-size: 0.6875rem; color: var(--text-muted); transition: color 200ms ease; }
	.rule-item.passes { color: var(--success); }
	.rule-icon { flex-shrink: 0; display: flex; }

	:global(.submit-btn) { width: 100%; }

	/* Invalid/Success states */
	.invalid-state, .success-state {
		display: flex; flex-direction: column; gap: 16px;
	}

	.invalid-state h1, .success-state h1 {
		font-size: 1.375rem; font-weight: 700; letter-spacing: -0.025em; margin: 0;
	}

	.invalid-state p, .success-state p {
		font-size: 0.8125rem; color: var(--text-secondary); margin: 0;
	}

	.invalid-icon {
		display: flex; align-items: center; justify-content: center;
		width: 52px; height: 52px;
		background: var(--error-subtle);
		border: 1px solid color-mix(in srgb, var(--error) 25%, transparent);
		border-radius: var(--radius-xl); color: var(--error);
	}

	.success-icon {
		display: flex; align-items: center; justify-content: center;
		width: 52px; height: 52px;
		background: var(--success-subtle);
		border: 1px solid color-mix(in srgb, var(--success) 25%, transparent);
		border-radius: var(--radius-xl); color: var(--success);
	}
</style>