<script>
  /** @type {'USD' | 'NGN'} */
  let currency = $state('USD');

  const plans = [
    {
      tier: 'Explorer',
      desc: 'For solo developers getting started.',
      featured: false,
      prices: { USD: { value: 0, display: 'Free' }, NGN: { value: 0, display: 'Free' } },
      cta: 'Get started',
      ctaStyle: 'btn btn-secondary',
      features: [
        '2 database connections',
        '5 backups (7-day retention)',
        '10 saved queries',
        '5 AI requests per day',
        '60-second query timeout',
      ],
    },
    {
      tier: 'Builder',
      desc: 'For developers who ship regularly.',
      featured: false,
      prices: { USD: { value: 9, display: '$9' }, NGN: { value: 7500, display: '₦7,500' } },
      cta: 'Start building',
      ctaStyle: 'btn btn-secondary',
      features: [
        '5 database connections',
        '25 backups (30-day retention)',
        '50 saved queries',
        '30 AI requests per day',
        '5-minute query timeout',
        'Scheduled backups',
        'Keep-alive pings',
      ],
    },
    {
      tier: 'Team',
      desc: 'For teams shipping together.',
      featured: true,
      prices: { USD: { value: 29, display: '$29' }, NGN: { value: 24000, display: '₦24,000' } },
      cta: 'Start with Team',
      ctaStyle: 'btn btn-primary',
      features: [
        '15 database connections',
        '100 backups (90-day retention)',
        '10 workspace members',
        '200 saved queries',
        '100 AI requests per day',
        '10-minute query timeout',
        'Real-time collaboration',
        'Schema diff comparisons',
        'Role-based access',
      ],
    },
    {
      tier: 'Mega Team',
      desc: 'For organizations at scale.',
      featured: false,
      prices: { USD: { value: 79, display: '$79' }, NGN: { value: 65000, display: '₦65,000' } },
      cta: 'Start with Mega',
      ctaStyle: 'btn btn-secondary',
      features: [
        '50 database connections',
        '500 backups (1-year retention)',
        '50 workspace members',
        'Unlimited saved queries',
        '500 AI requests per day',
        '20-minute query timeout',
        'Everything in Team',
        'Priority support',
      ],
    },
  ];

  const faqs = [
    {
      q: 'Can I try Calyphant before paying?',
      a: 'Yes. The Explorer plan is free forever — no credit card, no trial expiry. You get two database connections and full access to the core workspace. Upgrade only when you need more.',
    },
    {
      q: 'What happens to my data if I downgrade?',
      a: 'Your data stays exactly where it is — in your databases. Calyphant never stores your actual data. If you downgrade, features above your new tier are disabled, but nothing is deleted. Your saved queries, migration history, and backups remain intact within the new tier\'s limits.',
    },
    {
      q: 'Do you store my database credentials?',
      a: 'Connection strings are encrypted at rest using a key that never lives in the database itself. Even with full database access, an attacker cannot extract usable credentials without the separate encryption key.',
    },
    {
      q: 'Can I pay in my local currency?',
      a: 'We currently support USD and Nigerian Naira (NGN). Your currency is locked after your first payment. More currencies are coming based on demand.',
    },
    {
      q: 'What does "workspace members" mean?',
      a: 'Each workspace can have multiple members with different roles — owners, admins, editors, and viewers. The member limit applies per workspace. Solo plans include one member (you).',
    },
    {
      q: 'Do you offer refunds?',
      a: 'If you\'re not satisfied within the first 14 days of a paid plan, contact us for a full refund. No questions, no hassle.',
    },
  ];
</script>

<svelte:head>
  <title>Pricing — Calyphant</title>
  <meta name="description" content="Simple, transparent pricing for every team size. Start free with Explorer and scale as you grow. Pay in USD or NGN." />
</svelte:head>

<!-- ── Header ──────────────────────────────────────────────────── -->
<section class="mkt-section" style="padding-bottom: 0;">
  <div class="mkt-container mkt-center">
    <p class="mkt-eyebrow">Pricing</p>
    <h1 class="mkt-h1">Start free. Scale when you're ready.</h1>
    <p class="mkt-lead" style="margin-bottom: var(--space-8);">
      Every plan includes the full workspace experience. Pay only for the capacity you need.
    </p>

    <div class="pricing-toggle">
      <button class:active={currency === 'USD'} onclick={() => currency = 'USD'}>USD</button>
      <button class:active={currency === 'NGN'} onclick={() => currency = 'NGN'}>NGN</button>
    </div>
  </div>
</section>

<!-- ── Plan Cards ──────────────────────────────────────────────── -->
<section class="mkt-section">
  <div class="mkt-container">
    <div class="pricing-grid">
      {#each plans as plan (plan.tier)}
        <div class="pricing-card" class:featured={plan.featured}>
          <span class="pricing-tier">{plan.tier}</span>
          <span class="pricing-desc">{plan.desc}</span>

          <div class="pricing-amount">
            {#if plan.prices[currency].value === 0}
              <span class="pricing-value">Free</span>
            {:else}
              <span class="pricing-value">{plan.prices[currency].display}</span>
              <span class="pricing-period">/mo</span>
            {/if}
          </div>

          <ul class="pricing-features">
            {#each plan.features as feature (feature)}
              <li>
                <svg class="pricing-check" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>
                {feature}
              </li>
            {/each}
          </ul>

          <a href="/register" class={plan.ctaStyle} style="justify-content: center; width: 100%;">{plan.cta}</a>
        </div>
      {/each}
    </div>

    <!-- Enterprise -->
    <div class="pricing-enterprise">
      <p class="mkt-eyebrow">Enterprise</p>
      <h3 class="mkt-h3" style="margin-bottom: var(--space-2);">Need more?</h3>
      <p class="mkt-body" style="max-width: 480px; margin: 0 auto var(--space-5);">
        Custom limits, dedicated support, SSO, and SLAs. 
        Let's build a plan that fits your organization.
      </p>
      <a href="mailto:hello@calyphant.com" class="btn btn-primary btn-lg">Talk to us</a>
    </div>
  </div>
</section>

<!-- ── FAQ ──────────────────────────────────────────────────────── -->
<section class="mkt-section" style="background: var(--surface-subtle);">
  <div class="mkt-container mkt-center">
    <p class="mkt-eyebrow">FAQ</p>
    <h2 class="mkt-h2">Common questions</h2>

    <div class="faq-list">
      {#each faqs as faq (faq.q)}
        <details class="faq-item">
          <summary>{faq.q}</summary>
          <div class="faq-answer">{faq.a}</div>
        </details>
      {/each}
    </div>
  </div>
</section>

<!-- ── CTA ──────────────────────────────────────────────────────── -->
<section class="mkt-section">
  <div class="mkt-container">
    <div class="cta-section">
      <h2 class="mkt-h2">Start building today</h2>
      <p class="mkt-lead" style="margin: 0 auto var(--space-6);">
        Free forever. No credit card. Upgrade when your team grows.
      </p>
      <a href="/register" class="btn btn-primary btn-lg">Create your workspace</a>
    </div>
  </div>
</section>
