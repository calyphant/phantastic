<!-- src/routes/(app)/settings/billing/+page.svelte -->
<script lang="ts">
	import { onMount } from 'svelte';
	import {
		listPlans,
		getSubscription,
		listInvoices,
		getBillingLimits,
		initiateCheckout,
		type Plan,
		type SubscriptionStatus_,
		type Invoice,
		type BillingLimitsResponse,
		type BillingCurrency,
		type BillingTier,
	} from '$lib/api/billing';
	import { toasts } from '$lib/stores/toasts.svelte';
	import { auth } from '$lib/stores/auth.svelte';
	import { formatDate } from '$lib/utils/format';
	import Badge from '$lib/components/ui/Badge.svelte';
	import Button from '$lib/components/ui/Button.svelte';
	import Skeleton from '$lib/components/ui/Skeleton.svelte';

	let plans       = $state<Plan[]>([]);
	let sub         = $state<SubscriptionStatus_ | null>(null);
	let invoices    = $state<Invoice[]>([]);
	let limits      = $state<BillingLimitsResponse | null>(null);
	let loading     = $state(true);
	let upgrading   = $state<string | null>(null);

	let currency    = $state<BillingCurrency>('USD');

	const tierLabels: Record<string, string> = {
		free: 'Free', pro: 'Pro', team: 'Team', enterprise: 'Enterprise',
	};

	const tierColors: Record<string, 'neutral' | 'brand' | 'success' | 'pulse'> = {
		free: 'neutral', pro: 'brand', team: 'success', enterprise: 'pulse',
	};

	const subStatusColors: Record<string, 'success' | 'warning' | 'error' | 'info'> = {
		active: 'success', cancelled: 'warning', past_due: 'error', trialing: 'info',
	};

	async function load() {
		loading = true;
		try {
			const [plansRes, subRes, invoicesRes, limitsRes] = await Promise.allSettled([
				listPlans(),
				getSubscription(),
				listInvoices(),
				getBillingLimits(),
			]);

			if (plansRes.status === 'fulfilled') plans = plansRes.value.plans;
			if (subRes.status === 'fulfilled')    sub   = subRes.value;
			if (invoicesRes.status === 'fulfilled') invoices = invoicesRes.value.invoices;
			if (limitsRes.status === 'fulfilled')  limits = limitsRes.value;
		} catch { /* handled per-promise */ }
		finally { loading = false; }
	}

	async function handleUpgrade(tier: Exclude<BillingTier, 'free'>) {
		upgrading = tier;
		try {
			const res = await initiateCheckout({
				tier,
				currency,
				redirect_url: window.location.href,
			});
			window.location.href = res.payment_link;
		} catch (e: unknown) {
			toasts.error((e as Error)?.message ?? 'Checkout failed');
		} finally {
			upgrading = null;
		}
	}

	function formatLimit(val: number): string {
		if (val === -1) return '∞';
		return val.toLocaleString();
	}

	onMount(load);

	const currentTier = $derived(sub?.tier ?? auth.user?.tier ?? 'free');
</script>

<svelte:head>
	<title>Billing — Settings — Calyphant</title>
</svelte:head>

<div class="settings-page">
	<div class="sp-header">
		<h2 class="sp-title">Billing</h2>
		<p class="sp-desc">Manage your subscription and billing details.</p>
	</div>

	<!-- Current plan -->
	<section class="sp-section">
		<h3 class="sp-section-title">Current Plan</h3>
		{#if loading}
			<div class="billing-current-sk">
				<Skeleton width="80px" height="20px" radius="999px" />
				<Skeleton width="160px" height="13px" />
			</div>
		{:else}
			<div class="billing-current-card">
				<div class="billing-current-left">
					<Badge variant={tierColors[currentTier] ?? 'neutral'}>
						{tierLabels[currentTier] ?? currentTier}
					</Badge>
					{#if sub}
						<Badge variant={subStatusColors[sub.status] ?? 'neutral'}>
							{sub.status}
						</Badge>
					{/if}
				</div>
				{#if sub?.current_period_end}
					<span class="billing-renewal">
						{sub.status === 'cancelled' ? 'Access until' : 'Renews'}
						{formatDate(sub.current_period_end)}
					</span>
				{/if}
			</div>

			<!-- Limits -->
			{#if limits}
				<div class="billing-limits-grid">
					{#each ([
						['Connections',       limits.limits.connections],
						['Backups',           limits.limits.backups],
						['Members',           limits.limits.workspace_members],
						['Saved queries',     limits.limits.saved_queries],
						['AI requests/day',   limits.limits.ai_requests_per_day],
						['Query timeout',     limits.limits.query_timeout_seconds],
					] as [label: string, val: number][]) as [label, val] (label)}
						<div class="billing-limit-item">
							<span class="billing-limit-label">{label}</span>
							<span class="billing-limit-val">{formatLimit(val)}{label.includes('timeout') ? 's' : ''}</span>
						</div>
					{/each}
				</div>
			{/if}
		{/if}
	</section>

	<!-- Plan upgrade -->
	{#if currentTier !== 'enterprise'}
		<section class="sp-section">
			<div class="billing-plans-header">
				<h3 class="sp-section-title">Upgrade Plan</h3>
				<div class="billing-currency-toggle" role="group" aria-label="Select currency">
					{#each (['USD', 'NGN'] as BillingCurrency[]) as cur (cur)}
						<button
							class="currency-btn"
							class:active={currency === cur}
							onclick={() => (currency = cur)}
							aria-pressed={currency === cur}
						>
							{cur}
						</button>
					{/each}
				</div>
			</div>

			{#if loading}
				<div class="billing-plans-grid">
					{#each Array(3) as _, i (i)}
						<div class="billing-plan-sk">
							<Skeleton width="60px" height="20px" radius="999px" />
							<Skeleton width="80px" height="28px" />
							<Skeleton width="100%" height="11px" />
							<Skeleton width="80%" height="11px" />
							<Skeleton height="36px" radius="var(--radius-md)" />
						</div>
					{/each}
				</div>
			{:else}
				<div class="billing-plans-grid">
					{#each plans.filter(p => p.tier !== 'free') as plan (plan.tier)}
						{@const isCurrent = plan.tier === currentTier}
						{@const price = plan.prices[currency]}
						<div class="billing-plan-card" class:current={isCurrent}>
							{#if isCurrent}
								<span class="billing-current-badge">Current plan</span>
							{/if}
							<Badge variant={tierColors[plan.tier] ?? 'neutral'}>{tierLabels[plan.tier]}</Badge>
							<div class="billing-plan-price">
								<span class="billing-price-amount">{price.display}</span>
								<span class="billing-price-period">/month</span>
							</div>
							<ul class="billing-plan-features">
								{#each plan.features.slice(0, 5) as feat (feat)}
									<li>
										<svg xmlns="http://www.w3.org/2000/svg" width="11" height="11" viewBox="0 0 24 24"
											fill="none" stroke="currentColor" stroke-width="2.5"
											stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
											<polyline points="20 6 9 17 4 12"/>
										</svg>
										{feat}
									</li>
								{/each}
							</ul>
							{#if isCurrent}
								<Button variant="secondary" disabled>Current plan</Button>
							{:else}
								<Button
									variant="primary"
									loading={upgrading === plan.tier}
									onclick={() => handleUpgrade(plan.tier as Exclude<BillingTier, 'free'>)}
								>
									Upgrade to {tierLabels[plan.tier]}
								</Button>
							{/if}
						</div>
					{/each}
				</div>
			{/if}
		</section>
	{/if}

	<!-- Invoices -->
	<section class="sp-section">
		<h3 class="sp-section-title">Payment History</h3>
		{#if loading}
			{#each Array(3) as _, i (i)}
				<div class="invoice-sk">
					<Skeleton width="80px" height="13px" />
					<Skeleton width="60px" height="18px" radius="999px" />
					<Skeleton width="70px" height="13px" />
				</div>
			{/each}
		{:else if invoices.length === 0}
			<p class="billing-no-invoices">No payment history yet.</p>
		{:else}
			<div class="billing-invoices">
				{#each invoices as inv (inv.id)}
					<div class="billing-invoice-row">
						<span class="inv-date">{formatDate(inv.created_at)}</span>
						<span class="inv-tier">{tierLabels[inv.tier] ?? inv.tier}</span>
						<Badge variant={inv.status === 'successful' ? 'success' : inv.status === 'pending' ? 'warning' : 'error'}>
							{inv.status}
						</Badge>
						<span class="inv-amount">{inv.amount_display}</span>
					</div>
				{/each}
			</div>
		{/if}
	</section>
</div>

<style>
	.settings-page {
		padding: 32px;
		max-width: 700px;
		display: flex;
		flex-direction: column;
		gap: 32px;
	}

	.sp-header { display: flex; flex-direction: column; gap: 4px; }
	.sp-title { font-size: 1.125rem; font-weight: 700; letter-spacing: -0.02em; margin: 0; color: var(--text-primary); }
	.sp-desc  { font-size: 0.8125rem; color: var(--text-muted); margin: 0; }
	.sp-section { display: flex; flex-direction: column; gap: 14px; }
	.sp-section-title {
		font-size: 0.8125rem;
		font-weight: 600;
		color: var(--text-secondary);
		margin: 0;
		padding-bottom: 8px;
		border-bottom: 1px solid var(--border);
	}

	/* Current plan */
	.billing-current-sk { display: flex; flex-direction: column; gap: 8px; }

	.billing-current-card {
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: 14px 16px;
		background: var(--surface);
		border: 1px solid var(--border);
		border-radius: var(--radius-lg);
	}

	.billing-current-left { display: flex; align-items: center; gap: 8px; }

	.billing-renewal {
		font-size: 0.75rem;
		color: var(--text-muted);
	}

	.billing-limits-grid {
		display: grid;
		grid-template-columns: repeat(3, 1fr);
		gap: 1px;
		background: var(--border);
		border: 1px solid var(--border);
		border-radius: var(--radius-lg);
		overflow: hidden;
	}

	.billing-limit-item {
		display: flex;
		flex-direction: column;
		gap: 3px;
		padding: 12px 16px;
		background: var(--surface);
	}

	.billing-limit-label {
		font-size: 0.6875rem;
		font-weight: 600;
		letter-spacing: 0.04em;
		text-transform: uppercase;
		color: var(--text-muted);
	}

	.billing-limit-val {
		font-size: 1rem;
		font-weight: 700;
		font-family: var(--font-mono);
		color: var(--text-primary);
	}

	/* Plans */
	.billing-plans-header {
		display: flex;
		align-items: center;
		justify-content: space-between;
	}

	.billing-currency-toggle {
		display: flex;
		background: var(--surface-subtle);
		border: 1px solid var(--border);
		border-radius: var(--radius-sm);
		padding: 2px;
	}

	.currency-btn {
		padding: 3px 8px;
		background: none;
		border: none;
		border-radius: calc(var(--radius-sm) - 2px);
		cursor: pointer;
		font-size: 0.6875rem;
		font-weight: 600;
		color: var(--text-muted);
		transition: background 80ms, color 80ms;
	}
	.currency-btn.active { background: var(--surface); color: var(--text-primary); box-shadow: var(--shadow-xs); }

	.billing-plans-grid {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(200px, 1fr));
		gap: 12px;
	}

	.billing-plan-sk {
		background: var(--surface);
		border: 1px solid var(--border);
		border-radius: var(--radius-lg);
		padding: 20px;
		display: flex;
		flex-direction: column;
		gap: 10px;
	}

	.billing-plan-card {
		background: var(--surface);
		border: 1px solid var(--border);
		border-radius: var(--radius-lg);
		padding: 20px;
		display: flex;
		flex-direction: column;
		gap: 12px;
		position: relative;
		transition: box-shadow 150ms;
	}

	.billing-plan-card:hover { box-shadow: var(--shadow-md); }

	.billing-plan-card.current {
		border-color: color-mix(in srgb, var(--brand) 40%, transparent);
		background: color-mix(in srgb, var(--brand) 2%, var(--surface));
	}

	.billing-current-badge {
		position: absolute;
		top: -1px;
		right: 12px;
		font-size: 0.5625rem;
		font-weight: 600;
		padding: 2px 8px;
		background: var(--brand);
		color: white;
		border-radius: 0 0 var(--radius-sm) var(--radius-sm);
	}

	.billing-plan-price {
		display: flex;
		align-items: baseline;
		gap: 2px;
	}

	.billing-price-amount {
		font-size: 1.375rem;
		font-weight: 700;
		font-family: var(--font-mono);
		letter-spacing: -0.02em;
		color: var(--text-primary);
	}

	.billing-price-period {
		font-size: 0.75rem;
		color: var(--text-muted);
	}

	.billing-plan-features {
		list-style: none;
		padding: 0;
		margin: 0;
		display: flex;
		flex-direction: column;
		gap: 5px;
	}

	.billing-plan-features li {
		display: flex;
		align-items: center;
		gap: 6px;
		font-size: 0.75rem;
		color: var(--text-secondary);
	}

	.billing-plan-features li svg { color: var(--success); flex-shrink: 0; }

	/* Invoices */
	.billing-no-invoices {
		font-size: 0.8125rem;
		color: var(--text-muted);
		margin: 0;
	}

	.billing-invoices {
		border: 1px solid var(--border);
		border-radius: var(--radius-lg);
		overflow: hidden;
	}

	.billing-invoice-row {
		display: grid;
		grid-template-columns: 1fr auto auto auto;
		gap: 12px;
		align-items: center;
		padding: 10px 16px;
		border-bottom: 1px solid var(--border);
		background: var(--surface);
		font-size: 0.8125rem;
	}

	.billing-invoice-row:last-child { border-bottom: none; }

	.inv-date  { color: var(--text-muted); font-size: 0.75rem; }
	.inv-tier  { color: var(--text-secondary); font-weight: 500; }
	.inv-amount { font-family: var(--font-mono); font-weight: 600; color: var(--text-primary); }

	.invoice-sk {
		display: flex;
		align-items: center;
		gap: 12px;
		padding: 10px 0;
		border-bottom: 1px solid var(--border);
	}

	@media (max-width: 640px) {
		.settings-page { padding: 20px 16px; }
		.billing-limits-grid { grid-template-columns: repeat(2, 1fr); }
		.billing-invoice-row { grid-template-columns: 1fr auto; }
		.inv-tier { display: none; }
	}
</style>
