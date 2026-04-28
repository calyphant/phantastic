<!-- src/routes/(auth)/forgot-password/+page.svelte -->
<script lang="ts">
	import { forgotPassword } from '$lib/api/auth';
	import Button from '$lib/components/ui/Button.svelte';
	import Input from '$lib/components/ui/Input.svelte';

	const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

	let email        = $state('');
	let emailTouched = $state(false);
	let isSubmitting = $state(false);
	let submitted    = $state(false); // show success state

	const emailError = $derived(
		emailTouched && !EMAIL_RE.test(email.trim())
			? 'Enter a valid email address'
			: ''
	);

	const canSubmit = $derived(
		EMAIL_RE.test(email.trim()) && !isSubmitting
	);

	async function handleSubmit(e: SubmitEvent) {
		e.preventDefault();
		emailTouched = true;
		if (!canSubmit) return;

		isSubmitting = true;
		try {
			await forgotPassword(email.trim());
		} catch {
			// API always returns 204 regardless — anti-enumeration.
			// We eat the error and show the same success state.
		} finally {
			isSubmitting = false;
			submitted    = true;
		}
	}
</script>

<div class="forgot-card">
	{#if submitted}
		<!-- ── Success state ── -->
		<div class="success-state animate-fade-in-up">
			<span class="success-icon" aria-hidden="true">
				<svg xmlns="http://www.w3.org/2000/svg" width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="4" width="20" height="16" rx="2"/><path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7"/></svg>
			</span>
			<h1>Check your inbox</h1>
			<p>
				If <strong>{email}</strong> has an account, you'll receive a password
				reset link shortly. Check your spam folder if it doesn't arrive.
			</p>
			<a href="/login" class="back-link">
				<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="19" y1="12" x2="5" y2="12"/><polyline points="12 19 5 12 12 5"/></svg>
				Back to sign in
			</a>
		</div>
	{:else}
		<!-- ── Form state ── -->
		<header class="form-header">
			<h1>Reset password</h1>
			<p>Enter your email and we'll send you a reset link.</p>
		</header>

		<form onsubmit={handleSubmit} novalidate>
			<Input
				type="email"
				label="Email"
				placeholder="you@example.com"
				autocomplete="email"
				bind:value={email}
				error={emailError}
				onblur={() => (emailTouched = true)}
			/>

			<Button
				type="submit"
				variant="primary"
				size="lg"
				loading={isSubmitting}
				disabled={!canSubmit}
				class="submit-btn"
			>
				{isSubmitting ? 'Sending…' : 'Send reset link'}
			</Button>
		</form>

		<p class="switch-link">
			<a href="/login" class="back-link">
				<svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="19" y1="12" x2="5" y2="12"/><polyline points="12 19 5 12 12 5"/></svg>
				Back to sign in
			</a>
		</p>
	{/if}
</div>

<style>
	.forgot-card {
		width: 100%;
		max-width: 360px;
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

	form {
		display: flex;
		flex-direction: column;
		gap: 16px;
	}

	:global(.submit-btn) { width: 100%; }

	.back-link {
		display: inline-flex;
		align-items: center;
		gap: 5px;
		font-size: 0.8125rem;
		color: var(--text-muted);
		text-decoration: none;
		transition: color 120ms ease;
	}

	.back-link:hover {
		color: var(--brand);
		text-decoration: none;
	}

	.switch-link {
		margin: 0;
	}

	/* Success state */
	.success-state {
		display: flex;
		flex-direction: column;
		gap: 16px;
	}

	.success-icon {
		display: flex;
		align-items: center;
		justify-content: center;
		width: 52px;
		height: 52px;
		background: var(--success-subtle);
		border: 1px solid color-mix(in srgb, var(--success) 25%, transparent);
		border-radius: var(--radius-xl);
		color: var(--success);
	}

	.success-state h1 {
		font-size: 1.375rem;
		font-weight: 700;
		letter-spacing: -0.025em;
		margin: 0;
	}

	.success-state p {
		font-size: 0.8125rem;
		color: var(--text-secondary);
		line-height: 1.6;
		margin: 0;
	}

	.success-state strong {
		color: var(--text-primary);
		font-weight: 500;
	}
</style>
