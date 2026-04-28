<!-- src/routes/(marketing)/+page.svelte -->
<script lang="ts">
  // Stagger animation helper
  let heroVisible = $state(false);

  $effect(() => {
    const timer = setTimeout(() => (heroVisible = true), 50);
    return () => clearTimeout(timer);
  });

  const features = [
    {
      icon: `<svg width="20" height="20" viewBox="0 0 20 20" fill="none"><rect x="2" y="3" width="16" height="14" rx="2" stroke="currentColor" stroke-width="1.5"/><path d="M6 7h8M6 10h5M6 13h3" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>`,
      title: "Visual schema editor",
      desc: "Add columns, create indexes, and set up relationships — right from your browser. No SQL required unless you want it.",
    },
    {
      icon: `<svg width="20" height="20" viewBox="0 0 20 20" fill="none"><path d="M3 10h14M3 6h14M3 14h8" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/><circle cx="15" cy="14" r="3" stroke="currentColor" stroke-width="1.5"/><path d="M17 16l1.5 1.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>`,
      title: "AI-powered SQL",
      desc: "Type what you want in plain English. Get production-ready SQL back in seconds. It knows your schema.",
    },
    {
      icon: `<svg width="20" height="20" viewBox="0 0 20 20" fill="none"><path d="M4 14V8a2 2 0 012-2h8a2 2 0 012 2v6" stroke="currentColor" stroke-width="1.5"/><path d="M2 14h16" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/><path d="M10 6V4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>`,
      title: "Safe migrations",
      desc: "Every schema change gets a migration file. Preview the SQL, roll back if something breaks. Sleep easy.",
    },
    {
      icon: `<svg width="20" height="20" viewBox="0 0 20 20" fill="none"><path d="M10 3v3M17 10h-3M10 17v-3M3 10h3" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/><circle cx="10" cy="10" r="4" stroke="currentColor" stroke-width="1.5"/></svg>`,
      title: "Real-time collaboration",
      desc: "Your whole team sees schema changes live. Row-level locking stops collisions before they happen.",
    },
    {
      icon: `<svg width="20" height="20" viewBox="0 0 20 20" fill="none"><path d="M4 4l3 3m6 0l3-3M4 16l3-3m6 0l3 3" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/><rect x="7" y="7" width="6" height="6" rx="1" stroke="currentColor" stroke-width="1.5"/></svg>`,
      title: "Automatic backups",
      desc: "We back up your data on a schedule. Restore with a click, pick exactly which rows come back.",
    },
    {
      icon: `<svg width="20" height="20" viewBox="0 0 20 20" fill="none"><path d="M10 2C5.6 2 2 5.6 2 10s3.6 8 8 8 8-3.6 8-8-3.6-8-8-8z" stroke="currentColor" stroke-width="1.5"/><path d="M10 6v4l3 2" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>`,
      title: "Performance monitoring",
      desc: "Catch slow queries before your users do. See index usage, cache hit ratios, and table bloat at a glance.",
    },
  ];

  const works = [
    {
      step: "01",
      title: "Connect your database",
      desc: "Paste your PostgreSQL connection URL. We test it, detect your cloud provider, and load your schema in seconds.",
    },
    {
      step: "02",
      title: "Browse and edit, safely",
      desc: "Use the visual editor for schema changes, the SQL editor for queries, and the data grid for browsing rows — all in one tab.",
    },
    {
      step: "03",
      title: "Invite your team",
      desc: "Everyone works in the same workspace. Role-based permissions keep admins in control without slowing anyone down.",
    },
  ];

  const testimonials = [
    {
      quote: "We stopped losing schema changes in Slack threads. Everything is tracked, everything is reversible. That alone is worth it.",
      name: "Adaeze O.",
      role: "Lead Engineer",
      co: "Fintrac",
      avatar: "AO",
    },
    {
      quote: "The AI SQL feature is wild. I described what I needed, it wrote the query, and it was correct. First try.",
      name: "Kelechi M.",
      role: "Backend Developer",
      co: "Wovestack",
      avatar: "KM",
    },
    {
      quote: "Our DBA used to be the bottleneck. Now the whole team can safely browse and query production data.",
      name: "Temi A.",
      role: "CTO",
      co: "Payvise",
      avatar: "TA",
    },
  ];

  const faqs = [
    {
      q: "Do you support databases other than PostgreSQL?",
      a: "Not yet. We're built specifically for PostgreSQL — which means we can go deep on features instead of going wide. pgvector, PostGIS, extensions — all supported.",
    },
    {
      q: "Is my database connection secure?",
      a: "Yes. We never store your connection URL in plain text. We test the connection and then only keep the metadata we need to show you your schema.",
    },
    {
      q: "Can I use this with Neon, Supabase, or Railway?",
      a: "Yes, and we detect them automatically. We even keep sleeping serverless databases awake with keep-alive pings if you turn that on.",
    },
    {
      q: "What happens if I exceed my plan's limits?",
      a: "We tell you clearly and offer to upgrade. We never silently delete data or block access to things you've already set up.",
    },
    {
      q: "Can I try it without a credit card?",
      a: "Yes. The Explorer plan is free. You get a real database workspace — not a demo — to start with.",
    },
  ];

  let openFaq = $state<number | null>(null);
</script>

<svelte:head>
  <title>Calyphant — The database workspace for PostgreSQL teams</title>
  <meta name="description" content="Browse, edit, and monitor your PostgreSQL databases as a team. Visual schema editor, AI-powered SQL, safe migrations, and automatic backups — all in one place." />
</svelte:head>

<!-- HERO -->
<section class="relative overflow-hidden pt-20 pb-28 md:pt-28 md:pb-36">
  <!-- Background grid -->
  <div class="pointer-events-none absolute inset-0 opacity-[0.025] dark:opacity-[0.04]"
    style="background-image: linear-gradient(var(--border) 1px, transparent 1px), linear-gradient(90deg, var(--border) 1px, transparent 1px); background-size: 40px 40px;">
  </div>

  <!-- Glow -->
  <div class="pointer-events-none absolute top-0 left-1/2 -translate-x-1/2 w-[800px] h-[400px] rounded-full opacity-[0.12]"
    style="background: radial-gradient(ellipse at center, #4f7cff 0%, transparent 70%);">
  </div>

  <div class="relative max-w-4xl mx-auto px-6 text-center">
    <!-- Badge -->
    <div class="inline-flex items-center gap-2 px-3 py-1.5 rounded-full border border-brand-border bg-brand-subtle mb-8 transition-all duration-700"
      class:opacity-0={!heroVisible} class:translate-y-2={!heroVisible}>
      <span class="dot dot-brand dot-pulse"></span>
      <span class="text-xs font-medium text-brand">PostgreSQL workspace built for teams</span>
    </div>

    <!-- Headline -->
    <h1 class="text-4xl md:text-6xl font-bold text-text-primary leading-[1.1] tracking-tight mb-6 transition-all duration-700 delay-100"
      class:opacity-0={!heroVisible} class:translate-y-4={!heroVisible}
      style="font-family: var(--font-mono)">
      Your database,<br />
      <span style="color: var(--brand)">finally tamed.</span>
    </h1>

    <!-- Sub-headline -->
    <p class="text-lg md:text-xl text-text-secondary max-w-2xl mx-auto mb-10 leading-relaxed transition-all duration-700 delay-200"
      class:opacity-0={!heroVisible} class:translate-y-4={!heroVisible}>
      Stop juggling psql, pgAdmin, and sticky notes. Calyphant gives your team one place to
      browse data, edit schemas, run queries, and sleep knowing your backups are there.
    </p>

    <!-- CTAs -->
    <div class="flex flex-col sm:flex-row items-center justify-center gap-3 mb-16 transition-all duration-700 delay-300"
      class:opacity-0={!heroVisible} class:translate-y-4={!heroVisible}>
      <a href="/register" class="btn btn-primary btn-lg w-full sm:w-auto px-8">
        Start for free
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none"><path d="M3 8h10M9 4l4 4-4 4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>
      </a>
      <a href="/pricing" class="btn btn-secondary btn-lg w-full sm:w-auto px-8">View pricing</a>
    </div>

    <!-- Social proof line -->
    <p class="text-xs text-text-muted transition-all duration-700 delay-500"
      class:opacity-0={!heroVisible}>
      No credit card needed · Free plan forever · Works with Neon, Supabase, Railway, RDS
    </p>
  </div>

  <!-- Hero visual — fake terminal/dashboard preview -->
  <div class="relative max-w-5xl mx-auto px-6 mt-16 transition-all duration-700 delay-500"
    class:opacity-0={!heroVisible} class:translate-y-8={!heroVisible}>
    <div class="card card-elevated overflow-hidden border border-border">
      <!-- Fake window chrome -->
      <div class="flex items-center gap-2 px-4 py-3 border-b border-border bg-surface-subtle">
        <div class="w-3 h-3 rounded-full bg-error opacity-70"></div>
        <div class="w-3 h-3 rounded-full bg-warning opacity-70"></div>
        <div class="w-3 h-3 rounded-full bg-success opacity-70"></div>
        <div class="ml-4 flex-1 max-w-xs bg-bg rounded border border-border px-3 py-1 text-xs text-text-muted font-mono">
          app.calyphant.com/w/my-startup
        </div>
      </div>

      <!-- Fake dashboard layout -->
      <div class="grid md:grid-cols-[220px_1fr] min-h-[380px] bg-bg">
        <!-- Sidebar -->
        <div class="border-r border-border p-3 hidden md:block bg-surface">
          <div class="text-xs text-text-muted font-semibold uppercase tracking-wider px-2 py-1.5 mb-1">Connections</div>
          <div class="nav-item nav-item-active text-xs gap-2">
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none"><circle cx="7" cy="7" r="5" stroke="currentColor" stroke-width="1.3"/><circle cx="7" cy="7" r="2" fill="currentColor"/></svg>
            production-db
          </div>
          <div class="nav-item text-xs gap-2">
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none"><circle cx="7" cy="7" r="5" stroke="currentColor" stroke-width="1.3"/><circle cx="7" cy="7" r="2" fill="currentColor"/></svg>
            staging-db
          </div>

          <div class="text-xs text-text-muted font-semibold uppercase tracking-wider px-2 py-1.5 mt-4 mb-1">Tables</div>
          {#each ["users", "orders", "products", "payments"] as t, i (t)}
            <div class="nav-item text-xs {i === 0 ? 'nav-item-active' : ''}">{t}</div>
          {/each}
        </div>

        <!-- Main panel -->
        <div class="p-4">
          <!-- Mini toolbar -->
          <div class="flex items-center gap-2 mb-4">
            <span class="badge badge-success text-xs">
              <span class="dot dot-success w-1.5 h-1.5"></span>
              Live
            </span>
            <span class="text-xs text-text-muted font-mono">users — 14,203 rows</span>
            <div class="ml-auto flex items-center gap-1.5">
              <button class="btn btn-secondary btn-sm text-xs">Filter</button>
              <button class="btn btn-primary btn-sm text-xs">+ New row</button>
            </div>
          </div>

          <!-- Fake data table -->
          <div class="border border-border rounded-lg overflow-hidden text-xs">
            <table class="w-full">
              <thead>
                <tr class="bg-surface-subtle border-b border-border">
                  {#each ["id", "email", "name", "plan", "created_at"] as col (col)}
                    <th class="text-left px-3 py-2 text-text-muted font-medium uppercase tracking-wide text-[10px] whitespace-nowrap">{col}</th>
                  {/each}
                </tr>
              </thead>
              <tbody>
                {#each [
                  ["1", "ada@example.com", "Ada Okonkwo", "builder", "2024-01-15"],
                  ["2", "kelechi@wov.io", "Kelechi M.", "team", "2024-01-18"],
                  ["3", "temi@payvise.co", "Temi Adeyemi", "explorer", "2024-01-22"],
                ] as row (row[0])}
                  <tr class="border-b border-border last:border-0 hover:bg-surface-subtle transition-colors">
                    <td class="px-3 py-2 text-text-muted font-mono">{row[0]}</td>
                    <td class="px-3 py-2 text-brand">{row[1]}</td>
                    <td class="px-3 py-2 text-text-primary">{row[2]}</td>
                    <td class="px-3 py-2">
                      <span class="badge {row[3] === 'team' ? 'badge-brand' : row[3] === 'builder' ? 'badge-success' : 'badge-neutral'} text-[10px]">{row[3]}</span>
                    </td>
                    <td class="px-3 py-2 text-text-muted font-mono">{row[4]}</td>
                  </tr>
                {/each}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>

    <!-- Subtle shadow beneath -->
    <div class="absolute -bottom-4 left-8 right-8 h-8 bg-brand/10 blur-xl rounded-full pointer-events-none"></div>
  </div>
</section>

<!-- LOGOS / TRUST BAR -->
<section class="border-y border-border py-8 bg-surface-subtle">
  <div class="max-w-4xl mx-auto px-6 text-center">
    <p class="text-xs text-text-muted uppercase tracking-wider mb-6">Works with every major PostgreSQL host</p>
    <div class="flex flex-wrap items-center justify-center gap-6 md:gap-10">
      {#each ["Neon", "Supabase", "Railway", "Render", "AWS RDS", "Google Cloud SQL"] as provider (provider)}
        <span class="text-sm font-semibold text-text-muted opacity-60" style="font-family: var(--font-mono)">{provider}</span>
      {/each}
    </div>
  </div>
</section>

<!-- PROBLEM SECTION -->
<section class="py-20 md:py-28">
  <div class="max-w-4xl mx-auto px-6">
    <div class="max-w-2xl mx-auto text-center mb-16">
      <h2 class="text-3xl md:text-4xl font-bold text-text-primary tracking-tight mb-4" style="font-family: var(--font-mono)">
        Managing a PostgreSQL database shouldn't feel like this.
      </h2>
      <p class="text-text-secondary text-lg">
        If any of these sound familiar, you're in the right place.
      </p>
    </div>

    <div class="grid md:grid-cols-3 gap-6">
      {#each [
        { icon: "😬", text: "Someone ran an ALTER TABLE on production at 2am and nobody else knew until things broke." },
        { icon: "🔍", text: "You can't remember which migration is which because they're all called 'fix_stuff.sql'." },
        { icon: "📢", text: "Your team asks you for every little data thing because they don't have safe access." },
        { icon: "🐢", text: "That one query is slow. You know it's slow. But finding out why takes a whole afternoon." },
        { icon: "🤞", text: "Backups exist. Probably. You haven't actually tested restoring one in a while." },
        { icon: "🗓️", text: "Schema drift between staging and production. Again." },
      ] as pain (pain.icon)}
        <div class="panel-subtle p-5 rounded-xl border border-border">
          <div class="text-2xl mb-3">{pain.icon}</div>
          <p class="text-sm text-text-secondary leading-relaxed">{pain.text}</p>
        </div>
      {/each}
    </div>
  </div>
</section>

<!-- FEATURES -->
<section class="py-20 md:py-28 bg-surface-subtle border-y border-border" id="features">
  <div class="max-w-5xl mx-auto px-6">
    <div class="max-w-2xl mx-auto text-center mb-16">
      <span class="badge badge-brand mb-4">What you get</span>
      <h2 class="text-3xl md:text-4xl font-bold text-text-primary tracking-tight mb-4" style="font-family: var(--font-mono)">
        Everything your database team needs
      </h2>
      <p class="text-text-secondary text-lg">
        One workspace. No more tab soup.
      </p>
    </div>

    <div class="grid md:grid-cols-2 lg:grid-cols-3 gap-5">
      {#each features as feat (feat.title)}
        <div class="card p-5 hover:shadow-md transition-shadow group">
          <div class="w-9 h-9 rounded-lg bg-brand-subtle flex items-center justify-center text-brand mb-4 group-hover:scale-110 transition-transform">
            <!-- eslint-disable-next-line svelte/no-at-html-tags -->
            {@html feat.icon}
          </div>
          <h3 class="font-semibold text-text-primary mb-2">{feat.title}</h3>
          <p class="text-sm text-text-secondary leading-relaxed">{feat.desc}</p>
        </div>
      {/each}
    </div>
  </div>
</section>

<!-- HOW IT WORKS -->
<section class="py-20 md:py-28" id="how-it-works">
  <div class="max-w-4xl mx-auto px-6">
    <div class="max-w-2xl mx-auto text-center mb-16">
      <span class="badge badge-neutral mb-4">Simple by design</span>
      <h2 class="text-3xl md:text-4xl font-bold text-text-primary tracking-tight mb-4" style="font-family: var(--font-mono)">
        Up in minutes, not days
      </h2>
    </div>

    <div class="grid md:grid-cols-3 gap-8 md:gap-12 relative">
      <!-- Connecting line on desktop -->
      <div class="hidden md:block absolute top-8 left-[calc(16.67%+1rem)] right-[calc(16.67%+1rem)] h-px bg-border"></div>

      {#each works as item (item.step)}
        <div class="flex flex-col items-center text-center">
          <div class="w-14 h-14 rounded-2xl border-2 border-brand bg-brand-subtle flex items-center justify-center mb-5 relative z-10">
            <span class="text-brand font-bold text-sm" style="font-family: var(--font-mono)">{item.step}</span>
          </div>
          <h3 class="font-semibold text-text-primary mb-3">{item.title}</h3>
          <p class="text-sm text-text-secondary leading-relaxed">{item.desc}</p>
        </div>
      {/each}
    </div>
  </div>
</section>

<!-- TESTIMONIALS -->
<section class="py-20 md:py-28 bg-surface-subtle border-y border-border">
  <div class="max-w-5xl mx-auto px-6">
    <div class="max-w-xl mx-auto text-center mb-16">
      <h2 class="text-3xl font-bold text-text-primary tracking-tight mb-3" style="font-family: var(--font-mono)">
        Teams that switched don't go back
      </h2>
    </div>

    <div class="grid md:grid-cols-3 gap-5">
      {#each testimonials as t (t.name)}
        <div class="card p-6 flex flex-col gap-4">
          <!-- Stars -->
          <div class="flex gap-0.5">
            {#each Array(5) as _, starIndex (starIndex)}
              <svg width="14" height="14" viewBox="0 0 14 14" fill="#f59e0b"><path d="M7 1l1.8 3.6L13 5.3l-3 2.9.7 4.1L7 10.4 3.3 12.3 4 8.2 1 5.3l4.2-.7L7 1z"/></svg>
            {/each}
          </div>

          <blockquote class="text-sm text-text-secondary leading-relaxed flex-1">
            "{t.quote}"
          </blockquote>

          <div class="flex items-center gap-3 pt-2 border-t border-border">
            <div class="w-8 h-8 rounded-full bg-brand-subtle flex items-center justify-center text-brand text-xs font-bold">
              {t.avatar}
            </div>
            <div>
              <p class="text-sm font-medium text-text-primary">{t.name}</p>
              <p class="text-xs text-text-muted">{t.role} · {t.co}</p>
            </div>
          </div>
        </div>
      {/each}
    </div>
  </div>
</section>

<!-- FAQ -->
<section class="py-20 md:py-28">
  <div class="max-w-2xl mx-auto px-6">
    <h2 class="text-3xl font-bold text-text-primary tracking-tight text-center mb-12" style="font-family: var(--font-mono)">
      Common questions
    </h2>

    <div class="flex flex-col gap-3">
      {#each faqs as faq, i (faq.q)}
        <div class="card overflow-hidden">
          <button
            class="w-full text-left px-5 py-4 flex items-center justify-between gap-4 hover:bg-surface-subtle transition-colors"
            onclick={() => (openFaq = openFaq === i ? null : i)}
          >
            <span class="font-medium text-text-primary text-sm">{faq.q}</span>
            <svg
              width="16" height="16" viewBox="0 0 16 16" fill="none"
              class="shrink-0 text-text-muted transition-transform duration-200"
              class:rotate-45={openFaq === i}
            >
              <path d="M8 3v10M3 8h10" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>
            </svg>
          </button>

          {#if openFaq === i}
            <div class="px-5 pb-5 text-sm text-text-secondary leading-relaxed border-t border-border pt-4">
              {faq.a}
            </div>
          {/if}
        </div>
      {/each}
    </div>
  </div>
</section>

<!-- FINAL CTA -->
<section class="py-20 md:py-28 bg-surface-subtle border-t border-border">
  <div class="max-w-3xl mx-auto px-6 text-center">
    <div class="inline-flex items-center gap-2 px-3 py-1.5 rounded-full border border-success-border bg-success-subtle mb-6">
      <span class="dot dot-success dot-pulse"></span>
      <span class="text-xs font-medium text-success">Free forever plan available</span>
    </div>

    <h2 class="text-3xl md:text-5xl font-bold text-text-primary tracking-tight mb-5" style="font-family: var(--font-mono)">
      Ready to actually enjoy<br />working with your database?
    </h2>

    <p class="text-lg text-text-secondary mb-10 leading-relaxed">
      Connect your first database in under two minutes.<br />
      No credit card. No complicated setup. Just plug in and go.
    </p>

    <div class="flex flex-col sm:flex-row items-center justify-center gap-3">
      <a href="/register" class="btn btn-primary btn-lg px-10 w-full sm:w-auto">
        Create free account
      </a>
      <a href="/login" class="btn btn-secondary btn-lg px-8 w-full sm:w-auto">I already have an account</a>
    </div>
  </div>
</section>

<style>
  .rotate-45 {
    transform: rotate(45deg);
  }

  :global(.transition-all) {
    transition-property: all;
    transition-timing-function: cubic-bezier(0.16, 1, 0.3, 1);
  }
</style>