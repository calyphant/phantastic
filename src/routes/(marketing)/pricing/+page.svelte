<!-- src/routes/(marketing)/pricing/+page.svelte -->
<script lang="ts">
  let currency = $state<"NGN" | "USD">("NGN");

  const plans = [
    {
      name: "Explorer",
      tier: "explorer",
      priceNGN: "Free",
      priceUSD: "Free",
      priceNoteNGN: "forever",
      priceNoteUSD: "forever",
      desc: "For individuals learning the ropes or running solo side projects.",
      cta: "Start free",
      href: "/register",
      highlight: false,
      limits: {
        connections: "3",
        members: "Just you",
        backups: "—",
        ai: "20 queries/day",
        migrations: "—",
        support: "Community",
      },
      features: [
        { label: "1 workspace", included: true },
        { label: "3 database connections", included: true },
        { label: "Visual schema editor", included: true },
        { label: "SQL query editor", included: true },
        { label: "Data table browser", included: true },
        { label: "AI assistant (20 queries/day)", included: true },
        { label: "Basic monitoring", included: true },
        { label: "Automated backups", included: false },
        { label: "Migration history", included: false },
        { label: "Team collaboration", included: false },
        { label: "Schema diff tool", included: false },
        { label: "Keep-alive for serverless DBs", included: false },
      ],
    },
    {
      name: "Builder",
      tier: "builder",
      priceNGN: "₦17,000",
      priceUSD: "$12",
      priceNoteNGN: "/ month",
      priceNoteUSD: "/ month",
      desc: "For professional developers who want safety, speed, and backups.",
      cta: "Start building",
      href: "/register?plan=builder",
      highlight: true,
      limits: {
        connections: "10",
        members: "Just you",
        backups: "100/month",
        ai: "Unlimited",
        migrations: "Unlimited",
        support: "Email",
      },
      features: [
        { label: "Everything in Explorer", included: true },
        { label: "10 database connections", included: true },
        { label: "Automated backups", included: true },
        { label: "Backup restore (point-in-time)", included: true },
        { label: "Migration history & rollbacks", included: true },
        { label: "AI assistant (unlimited)", included: true },
        { label: "Keep-alive for serverless DBs", included: true },
        { label: "Scheduled backups", included: true },
        { label: "Team collaboration", included: false },
        { label: "Schema diff tool", included: false },
        { label: "Workspace share links", included: false },
        { label: "Role-based access", included: false },
      ],
    },
    {
      name: "Team",
      tier: "team",
      priceNGN: "₦45,000",
      priceUSD: "$30",
      priceNoteNGN: "/ month",
      priceNoteUSD: "/ month",
      desc: "For teams that need to collaborate safely and audit everything.",
      cta: "Try Team",
      href: "/register?plan=team",
      highlight: false,
      limits: {
        connections: "25",
        members: "Up to 10",
        backups: "Unlimited",
        ai: "Unlimited",
        migrations: "Unlimited",
        support: "Priority",
      },
      features: [
        { label: "Everything in Builder", included: true },
        { label: "25 database connections", included: true },
        { label: "Up to 10 team members", included: true },
        { label: "Role-based permissions", included: true },
        { label: "Workspace share links", included: true },
        { label: "Schema diff tool", included: true },
        { label: "Advanced migration conflicts", included: true },
        { label: "Audit logs", included: false },
        { label: "Workspace subdomain", included: true },
        { label: "Priority email support", included: true },
        { label: "Unlimited backups", included: true },
        { label: "Backup scheduling", included: true },
      ],
    },
    {
      name: "Mega Team",
      tier: "mega_team",
      priceNGN: "₦120,000",
      priceUSD: "$80",
      priceNoteNGN: "/ month",
      priceNoteUSD: "/ month",
      desc: "For larger teams that need more scale, logs, and control.",
      cta: "Get Mega Team",
      href: "/register?plan=mega_team",
      highlight: false,
      limits: {
        connections: "75",
        members: "Up to 50",
        backups: "Unlimited",
        ai: "Unlimited",
        migrations: "Unlimited",
        support: "Priority + SLA",
      },
      features: [
        { label: "Everything in Team", included: true },
        { label: "75 database connections", included: true },
        { label: "Up to 50 team members", included: true },
        { label: "Full audit logs", included: true },
        { label: "Extended query timeout (10 min)", included: true },
        { label: "Streaming row limits: 500k+", included: true },
        { label: "Custom backup retention", included: true },
        { label: "Priority support + SLA", included: true },
        { label: "Advanced schema diff (semantic)", included: true },
        { label: "Multiple workspace subdomains", included: true },
        { label: "Dedicated support channel", included: true },
        { label: "Enterprise onboarding", included: false },
      ],
    },
  ];

  const comparisons = [
    { label: "Connections", explorer: "3", builder: "10", team: "25", mega: "75" },
    { label: "Team members", explorer: "1", builder: "1", team: "10", mega: "50" },
    { label: "Backups / month", explorer: "—", builder: "100", team: "∞", mega: "∞" },
    { label: "AI queries / day", explorer: "20", builder: "∞", team: "∞", mega: "∞" },
    { label: "Query timeout", explorer: "60s", builder: "3 min", team: "5 min", mega: "10 min" },
    { label: "Backup restore", explorer: "—", builder: "✓", team: "✓", mega: "✓" },
    { label: "Migration history", explorer: "—", builder: "✓", team: "✓", mega: "✓" },
    { label: "Team collaboration", explorer: "—", builder: "—", team: "✓", mega: "✓" },
    { label: "Schema diff tool", explorer: "—", builder: "—", team: "✓", mega: "✓" },
    { label: "Audit logs", explorer: "—", builder: "—", team: "—", mega: "✓" },
    { label: "Support", explorer: "Community", builder: "Email", team: "Priority", mega: "SLA" },
  ];
</script>

<svelte:head>
  <title>Pricing — Calyphant</title>
  <meta name="description" content="Simple, transparent pricing for PostgreSQL teams of all sizes. Start free, upgrade when your team grows." />
</svelte:head>

<!-- Header -->
<section class="pt-20 pb-16 text-center relative overflow-hidden">
  <div class="pointer-events-none absolute inset-0" style="background-image: linear-gradient(color-mix(in srgb, var(--border) 40%, transparent) 1px, transparent 1px), linear-gradient(90deg, color-mix(in srgb, var(--border) 40%, transparent) 1px, transparent 1px); background-size: 40px 40px; opacity: 0.4;"></div>

  <div class="relative max-w-2xl mx-auto px-5 sm:px-8">
    <span class="text-[11px] font-semibold text-text-muted uppercase tracking-widest mb-3 block">No surprises</span>
    <h1 class="text-5xl md:text-6xl font-bold text-text-primary tracking-tight mb-5" style="font-family: var(--font-mono)">
      Simple pricing.
    </h1>
    <p class="text-lg text-text-secondary mb-8 leading-relaxed">
      Start free. Pay when you need more. No hidden fees, no seat taxes, no gotchas.
    </p>

    <!-- Currency toggle -->
    <div class="inline-flex items-center gap-1 p-1 bg-surface-subtle rounded-lg border border-border">
      {#each (["NGN", "USD"] as const) as cur (cur)}
        <button
          class="px-4 py-1.5 rounded-md text-sm font-medium transition-all duration-150 {currency === cur ? 'bg-surface shadow-sm text-text-primary border border-border' : 'text-text-muted hover:text-text-secondary'}"
          onclick={() => (currency = cur)}
        >
          {cur === "NGN" ? "₦ NGN" : "$ USD"}
        </button>
      {/each}
    </div>
  </div>
</section>

<!-- Plans grid -->
<section class="pb-24 px-5 sm:px-8">
  <div class="max-w-6xl mx-auto">
    <div class="grid sm:grid-cols-2 xl:grid-cols-4 gap-5">
      {#each plans as plan (plan.tier)}
        <div class="rounded-xl border p-6 flex flex-col gap-5 relative {plan.highlight ? 'border-brand shadow-lg bg-surface' : 'border-border bg-surface hover:border-border-strong'} transition-all duration-200">
          {#if plan.highlight}
            <div class="absolute -top-3.5 left-1/2 -translate-x-1/2 whitespace-nowrap">
              <span class="badge badge-brand text-[10px] px-3 py-1 h-auto">Most popular</span>
            </div>
          {/if}

          <div>
            <p class="text-xs font-semibold text-text-muted uppercase tracking-widest mb-2">{plan.name}</p>
            <div class="flex items-baseline gap-1 mb-1">
              <span class="text-3xl font-bold text-text-primary" style="font-family: var(--font-mono)">
                {currency === "NGN" ? plan.priceNGN : plan.priceUSD}
              </span>
              <span class="text-text-muted text-sm">
                {currency === "NGN" ? plan.priceNoteNGN : plan.priceNoteUSD}
              </span>
            </div>
            <p class="text-sm text-text-secondary leading-snug mt-3">{plan.desc}</p>
          </div>

          <a href={plan.href} class="btn w-full justify-center {plan.highlight ? 'btn-primary' : 'btn-secondary'} btn-sm h-9">
            {plan.cta}
          </a>

          <div class="flex flex-col gap-2.5">
            {#each plan.features as feat (feat.label)}
              <div class="flex items-start gap-2.5 {feat.included ? '' : 'opacity-40'}">
                {#if feat.included}
                  <svg width="14" height="14" viewBox="0 0 14 14" fill="none" class="mt-0.5 shrink-0 text-success"><path d="M2 7l3.5 3.5L12 3" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>
                {:else}
                  <svg width="14" height="14" viewBox="0 0 14 14" fill="none" class="mt-0.5 shrink-0 text-text-muted"><path d="M4 7h6" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>
                {/if}
                <span class="text-sm {feat.included ? 'text-text-secondary' : 'text-text-muted'}">{feat.label}</span>
              </div>
            {/each}
          </div>
        </div>
      {/each}
    </div>

    <!-- Enterprise -->
    <div class="mt-5 rounded-xl border border-border bg-surface p-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-5">
      <div>
        <p class="font-semibold text-text-primary mb-1">Enterprise</p>
        <p class="text-sm text-text-secondary">Custom connections, members, and SLAs. Dedicated support. We'll set you up exactly right.</p>
      </div>
      <a href="mailto:hello@calyphant.com" class="btn btn-secondary btn-sm whitespace-nowrap shrink-0">Talk to us →</a>
    </div>
  </div>
</section>

<!-- Comparison table -->
<section class="py-20 border-t border-border/60 bg-surface-subtle/50">
  <div class="max-w-4xl mx-auto px-5 sm:px-8">
    <h2 class="text-3xl font-bold text-text-primary tracking-tight text-center mb-12" style="font-family: var(--font-mono)">
      Side-by-side comparison
    </h2>

    <div class="rounded-xl border border-border overflow-hidden">
      <table class="w-full text-sm">
        <thead>
          <tr class="bg-surface-subtle border-b border-border">
            <th class="text-left px-4 py-3 text-text-muted font-medium text-xs uppercase tracking-wider">Feature</th>
            {#each ["Explorer", "Builder", "Team", "Mega Team"] as col (col)}
              <th class="text-center px-3 py-3 font-semibold text-text-primary text-xs uppercase tracking-wider whitespace-nowrap">{col}</th>
            {/each}
          </tr>
        </thead>
        <tbody>
          {#each comparisons as row, i (row.label)}
            <tr class="border-b border-border last:border-0 {i % 2 === 0 ? '' : 'bg-surface-subtle/30'}">
              <td class="px-4 py-3 text-text-secondary">{row.label}</td>
              {#each [row.explorer, row.builder, row.team, row.mega] as val, j (row.label + '-' + j)}
                <td class="px-3 py-3 text-center {val === '—' ? 'text-text-muted' : 'text-text-primary font-medium'}" style={val === '✓' ? 'color: var(--success)' : ''}>
                  {val}
                </td>
              {/each}
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
  </div>
</section>

<!-- FAQ block -->
<section class="py-20 border-t border-border/60">
  <div class="max-w-2xl mx-auto px-5 sm:px-8 text-center">
    <h2 class="text-3xl font-bold text-text-primary tracking-tight mb-5" style="font-family: var(--font-mono)">Still have questions?</h2>
    <p class="text-text-secondary mb-8">We're a small team and we genuinely read every email.</p>
    <a href="mailto:hello@calyphant.com" class="btn btn-primary px-8">Email us →</a>
  </div>
</section>