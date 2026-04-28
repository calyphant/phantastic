<!-- src/routes/(marketing)/+layout.svelte -->
<script lang="ts">
  import type { Snippet } from "svelte";
  import { page } from "$app/stores";

  let { children }: { children: Snippet } = $props();

  let mobileOpen = $state(false);

  const navLinks = [
    { href: "/pricing", label: "Pricing" },
    { href: "/#features", label: "Features" },
    { href: "/#how-it-works", label: "How it works" },
  ];
</script>

<div class="min-h-screen bg-bg flex flex-col">
  <!-- Nav -->
  <header class="sticky top-0 z-50 border-b border-border bg-bg/80 backdrop-blur-md">
    <div class="max-w-6xl mx-auto px-6 h-14 flex items-center justify-between">
      <a href="/" class="flex items-center gap-2.5 no-underline">
        <svg width="28" height="28" viewBox="0 0 28 28" fill="none" xmlns="http://www.w3.org/2000/svg">
          <rect width="28" height="28" rx="7" fill="#4F7CFF"/>
          <path d="M8 14C8 10.686 10.686 8 14 8C16.093 8 17.933 9.06 19 10.667" stroke="white" stroke-width="2" stroke-linecap="round"/>
          <circle cx="14" cy="14" r="2.5" fill="white"/>
          <path d="M20 14C20 17.314 17.314 20 14 20C11.907 20 10.067 18.94 9 17.333" stroke="white" stroke-width="2" stroke-linecap="round"/>
        </svg>
        <span class="font-semibold text-text-primary text-base tracking-tight" style="font-family: var(--font-mono)">Calyphant</span>
      </a>

      <nav class="hidden md:flex items-center gap-1">
        {#each navLinks as link (link.href)}
          <a href={link.href} class="px-3 py-1.5 text-sm rounded-md transition-colors no-underline { $page.url.pathname === link.href ? 'text-text-primary bg-surface-subtle font-medium' : 'text-text-secondary hover:text-text-primary hover:bg-surface-subtle' }">
            {link.label}
          </a>
        {/each}
      </nav>

      <div class="hidden md:flex items-center gap-2">
        <a href="/login" class="btn btn-ghost btn-sm">Sign in</a>
        <a href="/register" class="btn btn-primary btn-sm">Start free</a>
      </div>

      <button
        class="md:hidden btn btn-ghost btn-icon-sm"
        onclick={() => (mobileOpen = !mobileOpen)}
        aria-label="Toggle menu"
      >
        {#if mobileOpen}
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none"><path d="M2 2l12 12M14 2L2 14" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>
        {:else}
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none"><path d="M2 4h12M2 8h12M2 12h12" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>
        {/if}
      </button>
    </div>

    {#if mobileOpen}
      <div class="md:hidden border-t border-border bg-surface px-6 py-4 flex flex-col gap-1">
        {#each navLinks as link (link.href)}
          <a href={link.href} onclick={() => (mobileOpen = false)} class="px-3 py-2 text-sm rounded-md no-underline { $page.url.pathname === link.href ? 'text-text-primary bg-surface-subtle font-medium' : 'text-text-secondary hover:text-text-primary hover:bg-surface-subtle' }">
            {link.label}
          </a>
        {/each}
        <div class="border-t border-border mt-3 pt-3 flex flex-col gap-2">
          <a href="/login" class="btn btn-secondary btn-sm w-full text-center">Sign in</a>
          <a href="/register" class="btn btn-primary btn-sm w-full text-center">Start free</a>
        </div>
      </div>
    {/if}
  </header>

  <main class="flex-1">
    {@render children()}
  </main>

  <!-- Footer -->
  <footer class="border-t border-border bg-surface-subtle">
    <div class="max-w-6xl mx-auto px-6 py-12">
      <div class="grid grid-cols-2 md:grid-cols-4 gap-8 mb-12">
        <div class="col-span-2 md:col-span-1">
          <a href="/" class="flex items-center gap-2 no-underline mb-4">
            <svg width="24" height="24" viewBox="0 0 28 28" fill="none">
              <rect width="28" height="28" rx="7" fill="#4F7CFF"/>
              <path d="M8 14C8 10.686 10.686 8 14 8C16.093 8 17.933 9.06 19 10.667" stroke="white" stroke-width="2" stroke-linecap="round"/>
              <circle cx="14" cy="14" r="2.5" fill="white"/>
              <path d="M20 14C20 17.314 17.314 20 14 20C11.907 20 10.067 18.94 9 17.333" stroke="white" stroke-width="2" stroke-linecap="round"/>
            </svg>
            <span class="font-semibold text-text-primary text-sm" style="font-family: var(--font-mono)">Calyphant</span>
          </a>
          <p class="text-text-muted text-sm leading-relaxed">The database workspace built for teams who care about their data.</p>
        </div>

        <div>
          <p class="text-xs font-semibold text-text-muted uppercase tracking-wider mb-3">Product</p>
          <div class="flex flex-col gap-2">
            <a href="/#features" class="text-sm text-text-secondary hover:text-text-primary no-underline">Features</a>
            <a href="/pricing" class="text-sm text-text-secondary hover:text-text-primary no-underline">Pricing</a>
            <a href="/#how-it-works" class="text-sm text-text-secondary hover:text-text-primary no-underline">How it works</a>
          </div>
        </div>

        <div>
          <p class="text-xs font-semibold text-text-muted uppercase tracking-wider mb-3">Company</p>
          <div class="flex flex-col gap-2">
            <a href="/privacy" class="text-sm text-text-secondary hover:text-text-primary no-underline">Privacy</a>
            <a href="/terms" class="text-sm text-text-secondary hover:text-text-primary no-underline">Terms</a>
          </div>
        </div>

        <div>
          <p class="text-xs font-semibold text-text-muted uppercase tracking-wider mb-3">Get started</p>
          <div class="flex flex-col gap-2">
            <a href="/register" class="text-sm text-text-secondary hover:text-text-primary no-underline">Create account</a>
            <a href="/login" class="text-sm text-text-secondary hover:text-text-primary no-underline">Sign in</a>
          </div>
        </div>
      </div>

      <div class="border-t border-border pt-6 flex flex-col sm:flex-row items-center justify-between gap-4">
        <p class="text-xs text-text-muted">© {new Date().getFullYear()} Calyphant. All rights reserved.</p>
        <p class="text-xs text-text-muted">Built for PostgreSQL teams</p>
      </div>
    </div>
  </footer>
</div>