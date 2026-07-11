<!-- src/routes/(marketing)/+page.svelte -->
<script lang="ts">
  import { Accordion as AccordionPrimitive } from "bits-ui";

  let visible = $state(false);

  $effect(() => {
    const t = setTimeout(() => (visible = true), 60);
    return () => clearTimeout(t);
  });

  const features = [
    {
      icon: `<svg width="18" height="18" viewBox="0 0 20 20" fill="none"><rect x="2.5" y="3.5" width="15" height="13" rx="1.5" stroke="currentColor" stroke-width="1.4"/><path d="M2.5 7.5h15" stroke="currentColor" stroke-width="1.4"/><path d="M7 11h3M7 14h2" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>`,
      title: "Visual schema editor",
      desc: "Click to add a column. Drag to reorder. Set up foreign keys with a dropdown. No SQL knowledge required — but the SQL is always there if you want it.",
      tag: "Schema",
    },
    {
      icon: `<svg width="18" height="18" viewBox="0 0 20 20" fill="none"><path d="M4 5h12M4 9h8" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/><path d="M13 13l2 2 3-3" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
      title: "AI that knows your schema",
      desc: "Type \"show me all users who haven't logged in this month\" and get exact SQL back. It reads your actual tables, columns, and relationships.",
      tag: "AI",
    },
    {
      icon: `<svg width="18" height="18" viewBox="0 0 20 20" fill="none"><path d="M5 15V9a2 2 0 012-2h6a2 2 0 012 2v6" stroke="currentColor" stroke-width="1.4"/><path d="M3 15h14" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/><path d="M10 7V5" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>`,
      title: "Migrations that don't bite",
      desc: "Every schema change generates a migration file automatically. Preview the SQL before it runs. Roll back with one click if something goes sideways.",
      tag: "Migrations",
    },
    {
      icon: `<svg width="18" height="18" viewBox="0 0 20 20" fill="none"><circle cx="7" cy="10" r="3" stroke="currentColor" stroke-width="1.4"/><circle cx="13" cy="10" r="3" stroke="currentColor" stroke-width="1.4"/><path d="M10 7v6" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>`,
      title: "Team collaboration built in",
      desc: "Everyone sees changes live. When two people edit the same row, we show who's in there. Role-based access keeps sensitive data safe.",
      tag: "Teams",
    },
    {
      icon: `<svg width="18" height="18" viewBox="0 0 20 20" fill="none"><path d="M4 6v8a2 2 0 002 2h8a2 2 0 002-2V9l-4-4H6a2 2 0 00-2 3z" stroke="currentColor" stroke-width="1.4"/><path d="M12 5v4h4" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>`,
      title: "Backups that actually restore",
      desc: "Automated backups on a schedule. Pick a timestamp, pick which tables, restore exactly what you need. We test the restore process so you don't have to.",
      tag: "Backups",
    },
    {
      icon: `<svg width="18" height="18" viewBox="0 0 20 20" fill="none"><path d="M10 3v2M17 10h-2M10 17v-2M3 10h2" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/><circle cx="10" cy="10" r="4" stroke="currentColor" stroke-width="1.4"/></svg>`,
      title: "Find slow queries instantly",
      desc: "See which queries are dragging your app down, how often they run, and what fixing them would do. From insight to migration in minutes.",
      tag: "Monitoring",
    },
  ];

  const steps = [
    {
      num: "1",
      title: "Paste your connection URL",
      desc: "We connect, test it, and load your schema. We detect Neon, Supabase, Railway, RDS automatically — no extra config.",
      code: "postgresql://user:pass@db.neon.tech/myapp",
    },
    {
      num: "2",
      title: "Browse, edit, and query",
      desc: "Your tables, your data, your schema — all in one tab. Edit rows like a spreadsheet. Write SQL when you want to. Use AI when you don't.",
      code: null,
    },
    {
      num: "3",
      title: "Invite your team",
      desc: "Send an invite link. Set roles. Everyone works in the same workspace without stepping on each other.",
      code: null,
    },
  ];

  const testimonials = [
    {
      quote: "We had three schema incidents in one month before Calyphant. Since switching, zero. The migration history alone is worth the price.",
      name: "Adaeze O.",
      role: "Engineering Lead",
      company: "Fintrac",
      initials: "AO",
      color: "#4f7cff",
    },
    {
      quote: "I described a complex join to the AI assistant and it wrote it perfectly. I didn't even need to check it. That's never happened before.",
      name: "Kelechi M.",
      role: "Backend Developer",
      company: "Wovestack",
      initials: "KM",
      color: "#22c55e",
    },
    {
      quote: "Our non-technical ops team can now pull their own reports without asking engineering. That alone freed up 6 hours a week for me.",
      name: "Temi A.",
      role: "CTO",
      company: "Payvise",
      initials: "TA",
      color: "#a855f7",
    },
  ];

  const faqs = [
    {
      q: "Is it only for PostgreSQL?",
      a: "Yes, and that's intentional. We go deep on PostgreSQL-specific features — pgvector, PostGIS, extensions, advisory locks, EXPLAIN plans. Trying to support every database means being mediocre at all of them.",
    },
    {
      q: "Is my database connection safe?",
      a: "We encrypt all connection credentials at rest and never log them in plaintext. We connect to your database server-side, so your credentials never touch the browser.",
    },
    {
      q: "Does it work with Neon / Supabase / Railway / RDS?",
      a: "Yes to all of them, and we auto-detect which one you're using. For serverless databases that sleep, we have an optional keep-alive feature that pings them every few minutes so they're always ready.",
    },
    {
      q: "What if I go over my plan limits?",
      a: "We warn you clearly before you hit a limit, and we never delete your data or block your access without warning. You'll always have time to upgrade.",
    },
    {
      q: "Can I try it without a credit card?",
      a: "Yes. The Explorer plan is free forever. It's not a trial — it's a real plan with real features. You can upgrade whenever your team grows.",
    },
    {
      q: "Do I need to install anything?",
      a: "No. It's fully browser-based. If you need a CLI for local workflows, that's coming — but the web app is the main product.",
    },
  ];

  const pricingTiers = [
    {
      name: "Explorer",
      price: "Free",
      priceNote: "forever",
      desc: "For individuals and side projects getting started.",
      cta: "Start free",
      href: "/register",
      highlight: false,
      features: [
        "2 database connections",
        "Schema editor",
        "SQL query editor",
        "AI assistant (starter credits)",
        "Community support",
      ],
    },
    {
      name: "Team",
      price: "₦34,800",
      priceNote: "/ month",
      priceUSD: "$29",
      desc: "For professional developers who need safety and speed.",
      cta: "Start building",
      href: "/register?plan=team",
      highlight: true,
      features: [
        "Everything in Explorer",
        "30 connections",
        "Automated backups",
        "Migration history",
        "More AI credits, monthly",
        "Keep-alive for serverless DBs",
        "Up to 15 team members",
        "Email support",
      ],
    },
    {
      name: "Business",
      price: "₦94,800",
      priceNote: "/ month",
      priceUSD: "$79",
      desc: "For teams that need collaboration and control.",
      cta: "Try Business",
      href: "/register?plan=business",
      highlight: false,
      features: [
        "Everything in Team",
        "100 connections",
        "Up to 50 team members",
        "Role-based permissions",
        "Audit logs",
        "Schema diff tool",
        "Priority support",
      ],
    },
  ];
</script>

<svelte:head>
  <title>Calyphant — The PostgreSQL workspace for teams</title>
  <meta name="description" content="One place to browse your data, edit schemas, run queries, set up backups, and work with your team. Built specifically for PostgreSQL." />
</svelte:head>

<!-- ═══════════════════════════════════════════
     HERO
════════════════════════════════════════════ -->
<section class="relative overflow-hidden pt-24 pb-32 md:pt-32 md:pb-40">
  <!-- Grid background -->
  <div class="pointer-events-none absolute inset-0"
    style="background-image: linear-gradient(color-mix(in srgb, var(--border) 50%, transparent) 1px, transparent 1px), linear-gradient(90deg, color-mix(in srgb, var(--border) 50%, transparent) 1px, transparent 1px); background-size: 48px 48px; background-position: center; opacity: 0.5;">
  </div>

  <!-- Radial glow -->
  <div class="pointer-events-none absolute top-0 left-1/2 -translate-x-1/2 -translate-y-1/4 w-175 h-125 rounded-full"
    style="background: radial-gradient(ellipse at 50% 30%, color-mix(in oklab, var(--brand) 18%, transparent) 0%, transparent 65%); filter: blur(1px);">
  </div>

  <div class="relative max-w-5xl mx-auto px-5 sm:px-8 text-center">
    <!-- Eyebrow pill -->
    <div
      class="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full border bg-surface mb-8 transition-all duration-500"
      class:opacity-0={!visible}
      class:translate-y-2={!visible}
      style="border-color: var(--brand-border); background: var(--brand-subtle);"
    >
      <span class="w-1.5 h-1.5 rounded-full bg-brand animate-pulse"></span>
      <span class="text-xs font-medium text-brand tracking-wide">Built for PostgreSQL teams</span>
    </div>

    <!-- Headline -->
    <h1
      class="text-5xl sm:text-6xl md:text-7xl font-bold text-text-primary leading-[1.05] tracking-tight mb-7 transition-all duration-600 delay-75"
      class:opacity-0={!visible}
      class:translate-y-5={!visible}
      style="font-family: var(--font-mono); letter-spacing: -0.03em;"
    >
      Your database<br/>
      <span style="color: var(--brand)">finally has a home.</span>
    </h1>

    <!-- Subheadline -->
    <p
      class="text-lg sm:text-xl text-text-secondary max-w-2xl mx-auto mb-10 leading-relaxed transition-all duration-600 delay-150"
      class:opacity-0={!visible}
      class:translate-y-5={!visible}
    >
      Stop jumping between psql, pgAdmin, Slack threads, and sticky notes.
      Calyphant gives your whole team one place to work with your PostgreSQL databases —
      safely, visually, and together.
    </p>

    <!-- CTAs -->
    <div
      class="flex flex-col sm:flex-row items-center justify-center gap-3 mb-5 transition-all duration-600 delay-200"
      class:opacity-0={!visible}
      class:translate-y-5={!visible}
    >
      <a href="/register" class="btn btn-primary btn-lg px-8 w-full sm:w-auto gap-2 text-base h-11">
        Start for free
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none"><path d="M3 8h10M9 4l4 4-4 4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>
      </a>
      <a href="/pricing" class="btn btn-secondary btn-lg px-8 w-full sm:w-auto text-base h-11">
        See pricing
      </a>
    </div>

    <!-- Trust note -->
    <p
      class="text-sm text-text-muted transition-all duration-600 delay-300"
      class:opacity-0={!visible}
    >
      No credit card needed · Free plan available · Works with Neon, Supabase, Railway, RDS
    </p>
  </div>

  <!-- Dashboard preview -->
  <div
    class="relative max-w-5xl mx-auto px-5 sm:px-8 mt-18 transition-all duration-700 delay-400"
    class:opacity-0={!visible}
    class:translate-y-10={!visible}
  >
    <!-- Glow under card -->
    <div class="absolute -bottom-6 left-16 right-16 h-12 rounded-full pointer-events-none"
      style="background: radial-gradient(ellipse, color-mix(in oklab, var(--brand) 25%, transparent), transparent 70%); filter: blur(12px);">
    </div>

    <div class="relative rounded-xl border border-border overflow-hidden shadow-xl bg-surface">
      <!-- Window chrome -->
      <div class="flex items-center gap-2 px-4 py-3 border-b border-border bg-surface-subtle/80">
        <div class="w-2.5 h-2.5 rounded-full bg-error/70"></div>
        <div class="w-2.5 h-2.5 rounded-full bg-warning/70"></div>
        <div class="w-2.5 h-2.5 rounded-full bg-success/70"></div>
        <div class="ml-3 flex-1 max-w-sm bg-bg rounded-md border border-border px-3 py-1 text-[11px] text-text-muted font-mono flex items-center gap-2">
          <span class="w-1.5 h-1.5 rounded-full bg-success"></span>
          app.calyphant.com/w/acme-corp
        </div>
        <div class="ml-auto hidden sm:flex items-center gap-1.5">
          <span class="badge badge-brand text-[10px] px-1.5 py-0.5">
            <span class="w-1 h-1 rounded-full bg-brand mr-1 animate-pulse inline-block"></span>
            Live
          </span>
        </div>
      </div>

      <!-- App layout -->
      <div class="grid md:grid-cols-[210px_1fr] min-h-90 bg-bg">
        <!-- Sidebar -->
        <div class="border-r border-border bg-surface hidden md:flex flex-col">
          <!-- Workspace header -->
          <div class="px-3 py-3 border-b border-border">
            <div class="flex items-center gap-2 px-2 py-1.5 rounded-md bg-surface-subtle">
              <div class="w-5 h-5 rounded bg-brand flex items-center justify-center shrink-0">
                <span class="text-[9px] font-bold text-white">AC</span>
              </div>
              <span class="text-xs font-medium text-text-primary truncate">acme-corp</span>
              <svg width="12" height="12" viewBox="0 0 12 12" fill="none" class="ml-auto shrink-0 text-text-muted"><path d="M2 4l4 4 4-4" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"/></svg>
            </div>
          </div>

          <!-- Nav -->
          <div class="p-2 flex-1">
            <p class="text-[9px] font-semibold text-text-muted uppercase tracking-widest px-2 py-1.5">Connections</p>
            <div class="nav-item nav-item-active text-xs gap-2 mb-0.5">
              <svg width="12" height="12" viewBox="0 0 12 12" fill="none"><circle cx="6" cy="6" r="4" stroke="currentColor" stroke-width="1.2"/><circle cx="6" cy="6" r="1.5" fill="currentColor"/></svg>
              production-db
            </div>
            <div class="nav-item text-xs gap-2 opacity-60">
              <svg width="12" height="12" viewBox="0 0 12 12" fill="none"><circle cx="6" cy="6" r="4" stroke="currentColor" stroke-width="1.2"/><circle cx="6" cy="6" r="1.5" fill="currentColor"/></svg>
              staging-db
            </div>
            <div class="nav-item text-xs gap-2 opacity-40">
              <svg width="12" height="12" viewBox="0 0 12 12" fill="none"><circle cx="6" cy="6" r="4" stroke="currentColor" stroke-width="1.2"/><circle cx="6" cy="6" r="1.5" fill="currentColor"/></svg>
              dev-local
            </div>

            <p class="text-[9px] font-semibold text-text-muted uppercase tracking-widest px-2 py-1.5 mt-3">Tables</p>
            {#each [["users", true], ["orders", false], ["products", false], ["payments", false], ["sessions", false]] as [t, active] (t)}
              <div class="nav-item text-xs gap-2 {active ? 'nav-item-active' : ''}">
                <svg width="10" height="10" viewBox="0 0 10 10" fill="none"><rect x="0.5" y="0.5" width="9" height="9" rx="1" stroke="currentColor" stroke-width="0.8"/><path d="M0.5 3.5h9" stroke="currentColor" stroke-width="0.8"/></svg>
                {t}
              </div>
            {/each}
          </div>
        </div>

        <!-- Main content -->
        <div class="p-4 flex flex-col gap-3">
          <!-- Toolbar -->
          <div class="flex items-center gap-2 flex-wrap">
            <div class="flex items-center gap-1.5">
              <span class="text-sm font-semibold text-text-primary" style="font-family: var(--font-mono)">users</span>
              <span class="text-text-muted text-xs">—</span>
              <span class="text-text-muted text-xs">14,203 rows</span>
            </div>
            <div class="ml-auto flex items-center gap-1.5">
              <button class="btn btn-secondary btn-sm text-xs h-7">
                <svg width="12" height="12" viewBox="0 0 12 12" fill="none"><path d="M1 3h10M3 6h6M5 9h2" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/></svg>
                Filter
              </button>
              <button class="btn btn-primary btn-sm text-xs h-7">
                <svg width="12" height="12" viewBox="0 0 12 12" fill="none"><path d="M6 2v8M2 6h8" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>
                New row
              </button>
            </div>
          </div>

          <!-- Table -->
          <div class="border border-border rounded-lg overflow-hidden text-xs">
            <table class="w-full">
              <thead>
                <tr class="bg-surface-subtle/80 border-b border-border">
                  {#each ["id", "email", "full_name", "plan", "created_at"] as col (col)}
                    <th class="text-left px-3 py-2 text-[10px] font-semibold text-text-muted uppercase tracking-wider whitespace-nowrap" style="font-family: var(--font-mono)">{col}</th>
                  {/each}
                </tr>
              </thead>
              <tbody>
                {#each [
                  ["001", "ada@fintrac.ng", "Ada Okonkwo", "team", "2026-06-12"],
                  ["002", "kelechi@wov.io", "Kelechi Menakaya", "business", "2026-06-18"],
                  ["003", "temi@payvise.co", "Temi Adeyemi", "explorer", "2026-06-22"],
                ] as row, i (row[0])}
                  <tr class="border-b border-border last:border-0 hover:bg-surface-subtle/50 transition-colors" class:bg-brand-subtle={i === 0} class:border-brand-border={i === 0}>
                    <td class="px-3 py-2 font-mono text-text-muted">{row[0]}</td>
                    <td class="px-3 py-2 text-brand">{row[1]}</td>
                    <td class="px-3 py-2 text-text-primary font-medium">{row[2]}</td>
                    <td class="px-3 py-2">
                      <span class="badge text-[10px] py-0 {row[3] === 'team' ? 'badge-brand' : row[3] === 'business' ? 'badge-success' : 'badge-neutral'}">{row[3]}</span>
                    </td>
                    <td class="px-3 py-2 font-mono text-text-muted">{row[4]}</td>
                  </tr>
                {/each}
              </tbody>
            </table>
          </div>

          <!-- Pagination hint -->
          <div class="flex items-center justify-between text-[10px] text-text-muted px-1">
            <span>Showing 1–3 of 14,203</span>
            <div class="flex items-center gap-1.5">
              <button class="btn btn-ghost text-[10px] h-5 px-2 opacity-40">← Prev</button>
              <button class="btn btn-ghost text-[10px] h-5 px-2">Next →</button>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</section>

<!-- ═══════════════════════════════════════════
     TRUSTED BY / INTEGRATIONS
════════════════════════════════════════════ -->
<section class="border-y border-border/60 py-7 bg-surface-subtle/50">
  <div class="max-w-4xl mx-auto px-5 sm:px-8">
    <p class="text-[11px] text-text-muted uppercase tracking-widest text-center mb-6 font-semibold">Works with your existing PostgreSQL setup</p>
    <div class="flex flex-wrap items-center justify-center gap-x-8 gap-y-4">
      {#each ["Neon", "Supabase", "Railway", "Render", "AWS RDS", "Google Cloud SQL", "Azure"] as provider (provider)}
        <span class="text-sm font-medium text-text-muted/50 tracking-tight" style="font-family: var(--font-mono)">{provider}</span>
      {/each}
    </div>
  </div>
</section>

<!-- ═══════════════════════════════════════════
     PROBLEM → SOLUTION
════════════════════════════════════════════ -->
<section class="py-24 md:py-32">
  <div class="max-w-5xl mx-auto px-5 sm:px-8">
    <div class="grid md:grid-cols-2 gap-12 md:gap-20 items-center">
      <!-- Problem side -->
      <div>
        <span class="text-[11px] font-semibold text-text-muted uppercase tracking-widest mb-3 block">Sound familiar?</span>
        <h2 class="text-3xl md:text-4xl font-bold text-text-primary tracking-tight mb-8 leading-tight" style="font-family: var(--font-mono)">
          Managing databases<br/> without a system is<br/> <span style="color: var(--error)">exhausting.</span>
        </h2>
        <div class="flex flex-col gap-4">
          {#each [
            "Someone ran ALTER TABLE on production and nobody noticed until users complained.",
            "You can't roll back because there's no migration history. Just vibes.",
            "Your DBA is a bottleneck because nobody else has safe access.",
            "You have backups. Probably. You haven't tested restoring one in months.",
            "Schema in staging is different from production and nobody knows why.",
          ] as pain (pain)}
            <div class="flex items-start gap-3">
              <div class="w-5 h-5 rounded-full border border-error/30 bg-error-subtle flex items-center justify-center shrink-0 mt-0.5">
                <svg width="10" height="10" viewBox="0 0 10 10" fill="none"><path d="M2 2l6 6M8 2L2 8" stroke="var(--error)" stroke-width="1.2" stroke-linecap="round"/></svg>
              </div>
              <p class="text-sm text-text-secondary leading-relaxed">{pain}</p>
            </div>
          {/each}
        </div>
      </div>

      <!-- Solution side -->
      <div>
        <span class="text-[11px] font-semibold text-brand uppercase tracking-widest mb-3 block">How Calyphant fixes it</span>
        <h2 class="text-3xl md:text-4xl font-bold text-text-primary tracking-tight mb-8 leading-tight" style="font-family: var(--font-mono)">
          One workspace.<br/> Every change tracked.<br/> <span style="color: var(--success)">Always safe.</span>
        </h2>
        <div class="flex flex-col gap-4">
          {#each [
            "Every schema change creates a migration file. You see the SQL before it runs.",
            "Roll back any migration with one click. Full history, always.",
            "Your whole team gets access with roles that match what they actually need.",
            "Automated backups run on a schedule. Restore specific tables, specific rows.",
            "Schema diff tool shows exactly what's different between environments.",
          ] as benefit (benefit)}
            <div class="flex items-start gap-3">
              <div class="w-5 h-5 rounded-full border bg-success-subtle flex items-center justify-center shrink-0 mt-0.5" style="border-color: var(--success-border)">
                <svg width="10" height="10" viewBox="0 0 10 10" fill="none"><path d="M2 5l2.5 2.5L8 2.5" stroke="var(--success)" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/></svg>
              </div>
              <p class="text-sm text-text-secondary leading-relaxed">{benefit}</p>
            </div>
          {/each}
        </div>
      </div>
    </div>
  </div>
</section>

<!-- ═══════════════════════════════════════════
     FEATURES
════════════════════════════════════════════ -->
<section class="py-24 md:py-32 bg-surface-subtle/50 border-y border-border/60" id="features">
  <div class="max-w-5xl mx-auto px-5 sm:px-8">
    <div class="max-w-xl mx-auto text-center mb-16">
      <span class="text-[11px] font-semibold text-text-muted uppercase tracking-widest mb-3 block">Everything in one place</span>
      <h2 class="text-4xl md:text-5xl font-bold text-text-primary tracking-tight leading-tight" style="font-family: var(--font-mono)">
        The full toolkit,<br/>not a feature list.
      </h2>
      <p class="text-text-secondary mt-4 text-lg">
        Every tool you need to work with your database confidently — built to work together.
      </p>
    </div>

    <div class="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
      {#each features as feat (feat.title)}
        <div class="bg-surface rounded-xl border border-border p-5 hover:border-brand/40 hover:shadow-md transition-all duration-200 group flex flex-col gap-4">
          <div class="flex items-center justify-between">
            <div class="w-9 h-9 rounded-lg bg-brand-subtle text-brand flex items-center justify-center group-hover:scale-110 transition-transform duration-200">
              <!-- eslint-disable-next-line svelte/no-at-html-tags -->
              {@html feat.icon}
            </div>
            <span class="text-[10px] font-semibold text-text-muted bg-surface-subtle px-2 py-0.5 rounded-full border border-border tracking-wide">{feat.tag}</span>
          </div>
          <div>
            <h3 class="font-semibold text-text-primary mb-2 text-[15px]">{feat.title}</h3>
            <p class="text-sm text-text-secondary leading-relaxed">{feat.desc}</p>
          </div>
        </div>
      {/each}
    </div>
  </div>
</section>

<!-- ═══════════════════════════════════════════
     HOW IT WORKS
════════════════════════════════════════════ -->
<section class="py-24 md:py-32" id="how-it-works">
  <div class="max-w-4xl mx-auto px-5 sm:px-8">
    <div class="max-w-xl text-center mx-auto mb-16">
      <span class="text-[11px] font-semibold text-text-muted uppercase tracking-widest mb-3 block">Setup takes minutes</span>
      <h2 class="text-4xl md:text-5xl font-bold text-text-primary tracking-tight leading-tight" style="font-family: var(--font-mono)">
        From zero to<br/>working in 3 steps.
      </h2>
    </div>

    <div class="flex flex-col gap-4">
      {#each steps as step, i (step.num)}
        <div class="flex gap-6 items-start group">
          <div class="flex flex-col items-center shrink-0">
            <div class="w-10 h-10 rounded-xl border-2 border-brand bg-brand-subtle text-brand font-bold text-sm flex items-center justify-center shrink-0" style="font-family: var(--font-mono)">
              {step.num}
            </div>
            {#if i < steps.length - 1}
              <div class="w-px flex-1 min-h-12 mt-2 bg-linear-to-b from-brand/30 to-transparent"></div>
            {/if}
          </div>
          <div class="pb-8 flex-1 min-w-0">
            <h3 class="font-semibold text-text-primary text-lg mb-2">{step.title}</h3>
            <p class="text-text-secondary text-sm leading-relaxed mb-3">{step.desc}</p>
            {#if step.code}
              <div class="max-w-full bg-surface-subtle border border-border rounded-lg px-4 py-2.5">
                <code class="text-xs text-brand break-all" style="font-family: var(--font-mono)">{step.code}</code>
              </div>
            {/if}
          </div>
        </div>
      {/each}
    </div>
  </div>
</section>

<!-- ═══════════════════════════════════════════
     TESTIMONIALS
════════════════════════════════════════════ -->
<section class="py-24 md:py-32 border-y border-border/60 bg-surface-subtle/50">
  <div class="max-w-5xl mx-auto px-5 sm:px-8">
    <div class="text-center mb-14">
      <h2 class="text-4xl font-bold text-text-primary tracking-tight" style="font-family: var(--font-mono)">
        Teams that switched<br/>don't go back.
      </h2>
    </div>

    <div class="grid md:grid-cols-3 gap-5">
      {#each testimonials as t (t.name)}
        <div class="bg-surface rounded-xl border border-border p-6 flex flex-col gap-5 hover:border-border-strong transition-colors">
          <!-- Stars -->
          <div class="flex gap-1">
            {#each { length: 5 } as _, s (s)}
              <svg width="14" height="14" viewBox="0 0 14 14" fill="#f59e0b"><path d="M7 1l1.8 3.6L13 5.3l-3 2.9.7 4.1L7 10.4 3.3 12.3 4 8.2 1 5.3l4.2-.7L7 1z"/></svg>
            {/each}
          </div>

          <blockquote class="text-sm text-text-secondary leading-relaxed flex-1">
            "{t.quote}"
          </blockquote>

          <div class="flex items-center gap-3 pt-3 border-t border-border">
            <div class="w-9 h-9 rounded-full flex items-center justify-center text-white text-xs font-bold shrink-0" style="background: {t.color}">
              {t.initials}
            </div>
            <div>
              <p class="text-sm font-semibold text-text-primary">{t.name}</p>
              <p class="text-xs text-text-muted">{t.role} · {t.company}</p>
            </div>
          </div>
        </div>
      {/each}
    </div>
  </div>
</section>

<!-- ═══════════════════════════════════════════
     PRICING TEASER
════════════════════════════════════════════ -->
<section class="py-24 md:py-32">
  <div class="max-w-5xl mx-auto px-5 sm:px-8">
    <div class="text-center mb-14">
      <span class="text-[11px] font-semibold text-text-muted uppercase tracking-widest mb-3 block">No surprises</span>
      <h2 class="text-4xl md:text-5xl font-bold text-text-primary tracking-tight" style="font-family: var(--font-mono)">
        Simple pricing.
      </h2>
      <p class="text-text-secondary mt-3 text-lg">Start free. Upgrade when your team grows.</p>
    </div>

    <div class="grid md:grid-cols-3 gap-5">
      {#each pricingTiers as tier (tier.name)}
        <div class="rounded-xl border p-6 flex flex-col gap-5 relative transition-all duration-200 {tier.highlight ? 'border-brand shadow-lg' : 'border-border bg-surface hover:border-border-strong'}">
          {#if tier.highlight}
            <div class="absolute -top-3 left-1/2 -translate-x-1/2">
              <span class="badge badge-brand text-[10px] px-3 py-1 h-auto">Most popular</span>
            </div>
          {/if}

          <div>
            <p class="text-sm font-semibold text-text-secondary mb-1">{tier.name}</p>
            <div class="flex items-baseline gap-1.5 mb-1">
              <span class="text-3xl font-bold text-text-primary" style="font-family: var(--font-mono)">{tier.price}</span>
              <span class="text-text-muted text-sm">{tier.priceNote}</span>
            </div>
            {#if tier.priceUSD}
              <p class="text-xs text-text-muted">or {tier.priceUSD}/mo in USD</p>
            {/if}
            <p class="text-sm text-text-secondary mt-3">{tier.desc}</p>
          </div>

          <div class="flex flex-col gap-2.5 flex-1">
            {#each tier.features as feat (feat)}
              <div class="flex items-start gap-2.5">
                <svg width="14" height="14" viewBox="0 0 14 14" fill="none" class="mt-0.5 shrink-0 text-success"><path d="M2 7l3.5 3.5L12 3" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>
                <span class="text-sm text-text-secondary">{feat}</span>
              </div>
            {/each}
          </div>

          <a href={tier.href} class="btn w-full justify-center {tier.highlight ? 'btn-primary' : 'btn-secondary'} btn-sm h-9 mt-2">
            {tier.cta}
          </a>
        </div>
      {/each}
    </div>

    <p class="text-center text-sm text-text-muted mt-8">
      Enterprise plan available with custom limits. <a href="mailto:hello@calyphant.com" class="text-brand hover:underline">Contact us.</a>
    </p>
  </div>
</section>

<!-- ═══════════════════════════════════════════
     FAQ
════════════════════════════════════════════ -->
<section class="py-24 md:py-32 border-t border-border/60 bg-surface-subtle/50">
  <div class="max-w-2xl mx-auto px-5 sm:px-8">
    <h2 class="text-4xl font-bold text-text-primary tracking-tight text-center mb-14" style="font-family: var(--font-mono)">
      Questions people ask.
    </h2>

    <AccordionPrimitive.Root type="single" class="flex flex-col gap-3">
      {#each faqs as faq, i (faq.q)}
        <AccordionPrimitive.Item
          value={String(i)}
          class="bg-surface rounded-xl border border-border overflow-hidden transition-colors duration-200 data-[state=open]:border-brand/40"
        >
          <AccordionPrimitive.Header>
            <AccordionPrimitive.Trigger
              class="w-full text-left px-5 py-4 flex items-center justify-between gap-4 hover:bg-surface-subtle/50 transition-colors group"
            >
              <span class="font-medium text-text-primary text-sm">{faq.q}</span>
              <svg
                width="16" height="16" viewBox="0 0 16 16" fill="none"
                class="shrink-0 text-text-muted transition-transform duration-200 group-data-[state=open]:rotate-45"
              >
                <path d="M8 3v10M3 8h10" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>
              </svg>
            </AccordionPrimitive.Trigger>
          </AccordionPrimitive.Header>
          <AccordionPrimitive.Content class="overflow-hidden data-[state=open]:animate-accordion-down data-[state=closed]:animate-accordion-up">
            <div class="px-5 pb-5 text-sm text-text-secondary leading-relaxed border-t border-border pt-4">
              {faq.a}
            </div>
          </AccordionPrimitive.Content>
        </AccordionPrimitive.Item>
      {/each}
    </AccordionPrimitive.Root>
  </div>
</section>

<!-- ═══════════════════════════════════════════
     FINAL CTA
════════════════════════════════════════════ -->
<section class="py-24 md:py-32 border-t border-border/60 relative overflow-hidden">
  <!-- Glow -->
  <div class="pointer-events-none absolute inset-0 flex items-center justify-center">
    <div class="w-150 h-100 rounded-full"
      style="background: radial-gradient(ellipse, color-mix(in oklab, var(--brand) 10%, transparent) 0%, transparent 70%); filter: blur(40px);">
    </div>
  </div>

  <div class="relative max-w-3xl mx-auto px-5 sm:px-8 text-center">
    <div class="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full border mb-7" style="border-color: var(--success-border); background: var(--success-subtle);">
      <span class="w-1.5 h-1.5 rounded-full bg-success animate-pulse"></span>
      <span class="text-xs font-medium text-success">Free plan available — no card needed</span>
    </div>

    <h2 class="text-4xl md:text-6xl font-bold text-text-primary tracking-tight mb-6 leading-tight" style="font-family: var(--font-mono)">
      Ready to actually enjoy<br/>
      <span style="color: var(--brand)">working with your database?</span>
    </h2>

    <p class="text-lg text-text-secondary mb-10 leading-relaxed max-w-xl mx-auto">
      Connect your first database in under two minutes. No complicated setup,
      no onboarding calls, no surprises.
    </p>

    <div class="flex flex-col sm:flex-row items-center justify-center gap-3">
      <a href="/register" class="btn btn-primary btn-lg px-10 w-full sm:w-auto text-base h-11">
        Create your free account
      </a>
      <a href="/login" class="btn btn-secondary btn-lg px-8 w-full sm:w-auto text-base h-11">
        I already have an account
      </a>
    </div>
  </div>
</section>

<style>
  .rotate-45 { transform: rotate(45deg); }
  .mt-18 { margin-top: 4.5rem; }

  :global(.transition-all) {
    transition-timing-function: cubic-bezier(0.16, 1, 0.3, 1);
  }
</style>