<script lang="ts">
  import type { PageProps } from './$types';
  import Button from '$lib/components/Button.svelte';
  import Spinner from '$lib/components/Spinner.svelte';
  import { authState } from '$lib/states/auth.svelte';
  import { pushToast } from '$lib/states/notifications.svelte';
  import { toUserMessage } from '$lib/api/errors';
  import * as billing from '$lib/api/billing';
  import type { BillingSubscription, BillingLimits } from '$lib/api/types';

  let { data }: PageProps = $props();

  let subscription = $state<BillingSubscription | null>(null);
  let limits = $state<BillingLimits | null>(null);
  let loading = $state(true);
  let checkingOut = $state(false);

  async function loadBilling() {
    if (!authState.accessToken) return;
    loading = true;
    const [subR, limR] = await Promise.all([
      billing.getCurrentSubscription({ token: authState.accessToken }),
      billing.getBillingLimits({ token: authState.accessToken }),
    ]);
    loading = false;
    if (subR.ok) subscription = subR.data;
    if (limR.ok) limits = limR.data;
  }

  $effect(() => { loadBilling(); });

  async function upgrade() {
    if (!authState.accessToken) return;
    checkingOut = true;
    const r = await billing.initiateCheckout(
      { tier: 'builder', currency: 'USD', redirect_url: `${window.location.origin}/${data.workspace.id}/settings/billing`, workspace_id: data.workspace.id },
      { token: authState.accessToken },
    );
    checkingOut = false;
    if (!r.ok) { pushToast({ level: 'error', title: toUserMessage(r.error) }); return; }
    window.location.href = r.data.payment_link;
  }
</script>

<svelte:head><title>Billing — {data.workspace.name}</title></svelte:head>

<div style="max-width:640px;">
  <h1 style="font-size:1.375rem;font-weight:700;color:var(--text-primary);margin:0 0 24px;">Billing</h1>

  {#if loading}
    <div style="display:flex;justify-content:center;padding:48px;"><Spinner size="md" /></div>
  {:else}
    <section style="background:var(--surface);border:1px solid var(--border);border-radius:12px;padding:20px;margin-bottom:20px;">
      <h2 style="font-size:1rem;font-weight:600;color:var(--text-primary);margin:0 0 4px;">Current Plan</h2>
      <p style="font-size:1.25rem;font-weight:700;color:var(--accent);text-transform:capitalize;margin:0 0 12px;">
        {subscription?.tier ?? data.workspace.billing_tier}
      </p>
      {#if (subscription?.tier ?? data.workspace.billing_tier) === 'explorer'}
        <Button variant="primary" size="sm" loading={checkingOut} onclick={upgrade}>Upgrade to Builder</Button>
      {:else}
        <p style="font-size:0.75rem;color:var(--text-muted);">Manage billing from the portal.</p>
      {/if}
    </section>

    {#if limits}
      <section style="background:var(--surface);border:1px solid var(--border);border-radius:12px;padding:20px;">
        <h2 style="font-size:1rem;font-weight:600;color:var(--text-primary);margin:0 0 12px;">Limits</h2>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;">
          <div>
            <span style="font-size:0.6875rem;color:var(--text-muted);text-transform:uppercase;font-weight:600;">Connections</span>
            <span style="display:block;font-size:1.125rem;font-weight:700;color:var(--text-primary);">{limits.limits.connections}</span>
          </div>
          <div>
            <span style="font-size:0.6875rem;color:var(--text-muted);text-transform:uppercase;font-weight:600;">Members</span>
            <span style="display:block;font-size:1.125rem;font-weight:700;color:var(--text-primary);">{limits.limits.workspace_members}</span>
          </div>
          <div>
            <span style="font-size:0.6875rem;color:var(--text-muted);text-transform:uppercase;font-weight:600;">AI calls/day</span>
            <span style="display:block;font-size:1.125rem;font-weight:700;color:var(--text-primary);">{limits.limits.ai_requests_per_day}</span>
          </div>
          <div>
            <span style="font-size:0.6875rem;color:var(--text-muted);text-transform:uppercase;font-weight:600;">Backups</span>
            <span style="display:block;font-size:1.125rem;font-weight:700;color:var(--text-primary);">{limits.limits.backups}</span>
          </div>
        </div>
      </section>
    {/if}
  {/if}
</div>
