<!-- src/routes/(marketing)/+layout.svelte -->
<script lang="ts">
  import type { Snippet } from "svelte";
  import { page } from "$app/stores";
  import ThemeToggle from "$lib/components/ui/ThemeToggle.svelte";

  let { children }: { children: Snippet } = $props();

  let mobileOpen = $state(false);

  const navLinks = [
    { href: "/pricing", label: "Pricing" },
    { href: "/#features", label: "Features" },
    { href: "/#how-it-works", label: "How it works" },
  ];

  function closeMobile() {
    mobileOpen = false;
  }
</script>

<div class="min-h-screen bg-bg flex flex-col" style="font-family: var(--font-sans)">
  <!-- Topbar -->
  <header
    class="sticky top-0 z-50 border-b border-border/60 bg-bg/90"
    style="backdrop-filter: saturate(180%) blur(16px); -webkit-backdrop-filter: saturate(180%) blur(16px);"
  >
    <div class="max-w-6xl mx-auto px-5 sm:px-8 h-14 flex items-center justify-between gap-4">
      <!-- Logo -->
      <a href="/" class="flex items-center gap-2.5 shrink-0 no-underline group">
        <div class="w-7 h-7 rounded-[7px] bg-brand flex items-center justify-center shadow-sm transition-transform duration-200 group-hover:scale-105">
          <svg width="28" height="28" viewBox="0 0 28 28" fill="none" aria-hidden="true">
            <rect width="28" height="28" rx="7" fill="var(--brand)"/>
            <path d="M8 14C8 10.686 10.686 8 14 8C16.093 8 17.933 9.06 19 10.667" stroke="white" stroke-width="2" stroke-linecap="round"/>
            <circle cx="14" cy="14" r="2.5" fill="white"/>
            <path d="M20 14C20 17.314 17.314 20 14 20C11.907 20 10.067 18.94 9 17.333" stroke="white" stroke-width="2" stroke-linecap="round"/>
          </svg>
        </div>
        <span class="font-semibold text-text-primary text-[15px] tracking-tight" style="font-family: var(--font-mono)">Calyphant</span>
      </a>

      <!-- Desktop nav -->
      <nav class="hidden md:flex items-center gap-0.5">
        {#each navLinks as link (link.href)}
          <a
            href={link.href}
            class="px-3 py-1.5 text-sm rounded-md transition-colors no-underline {$page.url.pathname === link.href
              ? 'text-text-primary bg-surface-subtle font-medium'
              : 'text-text-secondary hover:text-text-primary hover:bg-surface-subtle/80'}"
          >
            {link.label}
          </a>
        {/each}
      </nav>

      <!-- Desktop CTAs -->
      <div class="hidden md:flex items-center gap-2 shrink-0">
        <ThemeToggle size="sm" />
        <a href="/login" class="btn btn-ghost btn-sm text-text-secondary hover:text-text-primary">Sign in</a>
        <a href="/register" class="btn btn-primary btn-sm px-4">Start free →</a>
      </div>

      <!-- Mobile toggle -->
      <button
        class="md:hidden btn btn-ghost btn-icon-sm -mr-1 text-text-secondary"
        onclick={() => (mobileOpen = !mobileOpen)}
        aria-label="Toggle menu"
        aria-expanded={mobileOpen}
      >
        {#if mobileOpen}
          <svg width="18" height="18" viewBox="0 0 18 18" fill="none"><path d="M2 2l14 14M16 2L2 16" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>
        {:else}
          <svg width="18" height="18" viewBox="0 0 18 18" fill="none"><path d="M2 5h14M2 9h14M2 13h14" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>
        {/if}
      </button>
    </div>

    <!-- Mobile menu -->
    {#if mobileOpen}
      <div class="md:hidden border-t border-border bg-surface px-5 py-4 flex flex-col gap-1">
        <div class="pb-3 mb-1 border-b border-border/70 flex justify-end">
          <ThemeToggle size="sm" />
        </div>
        {#each navLinks as link (link.href)}
          <a
            href={link.href}
            onclick={closeMobile}
            class="px-3 py-2.5 text-sm rounded-md no-underline transition-colors {$page.url.pathname === link.href
              ? 'text-text-primary bg-surface-subtle font-medium'
              : 'text-text-secondary hover:text-text-primary hover:bg-surface-subtle/80'}"
          >
            {link.label}
          </a>
        {/each}
        <div class="border-t border-border mt-3 pt-3 flex flex-col gap-2">
          <a href="/login" onclick={closeMobile} class="btn btn-secondary btn-sm w-full justify-center">Sign in</a>
          <a href="/register" onclick={closeMobile} class="btn btn-primary btn-sm w-full justify-center">Start free →</a>
        </div>
      </div>
    {/if}
  </header>

  <main class="flex-1">
    {@render children()}
  </main>

  <!-- Footer -->
  <footer class="border-t border-border/60 bg-surface">
    <div class="max-w-6xl mx-auto px-5 sm:px-8 py-14">
      <div class="grid grid-cols-2 md:grid-cols-5 gap-8 mb-12">
        <!-- Brand col -->
        <div class="col-span-2">
          <a href="/" class="flex items-center gap-2 no-underline mb-4 group w-fit">
            <div class="w-6 h-6 rounded-md bg-brand flex items-center justify-center transition-transform duration-200 group-hover:scale-105">
              <svg width="14" height="14" viewBox="0 0 28 28" fill="none">
                <path d="M8 14C8 10.686 10.686 8 14 8C16.093 8 17.933 9.06 19 10.667" stroke="white" stroke-width="2" stroke-linecap="round"/>
                <circle cx="14" cy="14" r="2.5" fill="white"/>
                <path d="M20 14C20 17.314 17.314 20 14 20C11.907 20 10.067 18.94 9 17.333" stroke="white" stroke-width="2" stroke-linecap="round"/>
              </svg>
            </div>
            <span class="font-semibold text-text-primary text-sm" style="font-family: var(--font-mono)">Calyphant</span>
          </a>
          <p class="text-text-muted text-sm leading-relaxed max-w-xs">
            The PostgreSQL workspace your team actually wants to use.
          </p>
          <p class="text-text-muted/60 text-xs mt-4">Built in Lagos 🇳🇬 · Works everywhere</p>
        </div>

        <div>
          <p class="text-[11px] font-semibold text-text-muted uppercase tracking-wider mb-3">Product</p>
          <div class="flex flex-col gap-2.5">
            <a href="/#features" class="text-sm text-text-secondary hover:text-text-primary no-underline transition-colors">Features</a>
            <a href="/pricing" class="text-sm text-text-secondary hover:text-text-primary no-underline transition-colors">Pricing</a>
            <a href="/#how-it-works" class="text-sm text-text-secondary hover:text-text-primary no-underline transition-colors">How it works</a>
          </div>
        </div>

        <div>
          <p class="text-[11px] font-semibold text-text-muted uppercase tracking-wider mb-3">Company</p>
          <div class="flex flex-col gap-2.5">
            <a href="/privacy" class="text-sm text-text-secondary hover:text-text-primary no-underline transition-colors">Privacy</a>
            <a href="/terms" class="text-sm text-text-secondary hover:text-text-primary no-underline transition-colors">Terms</a>
          </div>
        </div>

        <div>
          <p class="text-[11px] font-semibold text-text-muted uppercase tracking-wider mb-3">Account</p>
          <div class="flex flex-col gap-2.5">
            <a href="/register" class="text-sm text-text-secondary hover:text-text-primary no-underline transition-colors">Sign up free</a>
            <a href="/login" class="text-sm text-text-secondary hover:text-text-primary no-underline transition-colors">Sign in</a>
          </div>
        </div>
      </div>

      <div class="border-t border-border/60 pt-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
        <p class="text-xs text-text-muted">© {new Date().getFullYear()} Calyphant. All rights reserved.</p>
        <div class="flex items-center gap-4">
          <a href="/privacy" class="text-xs text-text-muted hover:text-text-secondary no-underline transition-colors">Privacy</a>
          <a href="/terms" class="text-xs text-text-muted hover:text-text-secondary no-underline transition-colors">Terms</a>
        </div>
      </div>
    </div>
  </footer>
</div>
