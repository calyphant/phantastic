<script>
  import '$lib/assets/marketing.css';
  import { themeState } from '$lib/states/theme.svelte';
  import { page } from '$app/stores';

  let { children } = $props();
  let scrolled = $state(false);
  let mobileOpen = $state(false);

  const currentYear = new Date().getFullYear();

  $effect(() => {
    themeState.init();
    const onScroll = () => { scrolled = window.scrollY > 20; };
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
    return () => {
      window.removeEventListener('scroll', onScroll);
      themeState.destroy();
    };
  });

  // Close mobile menu on navigation
  $effect(() => {
    const _path = $page.url.pathname;
    void _path;
    mobileOpen = false;
  });

  function toggleTheme() {
    themeState.setTheme(themeState.isDark ? 'light' : 'dark');
  }
</script>

<!-- ── Navigation ──────────────────────────────────────────────── -->
<nav class="mkt-nav" class:scrolled aria-label="Main navigation">
  <div class="mkt-nav-inner">
    <a href="/" class="mkt-logo">calyphant</a>

    <ul class="mkt-nav-links">
      <li><a href="/#features">Features</a></li>
      <li><a href="/pricing">Pricing</a></li>
    </ul>

    <div class="mkt-nav-actions">
      <button class="mkt-theme-btn" onclick={toggleTheme} aria-label="Toggle theme">
        {#if themeState.isDark}
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <circle cx="12" cy="12" r="5"/><line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/><line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"/><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/>
          </svg>
        {:else}
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/>
          </svg>
        {/if}
      </button>

      <a href="/login" class="btn btn-ghost btn-sm">Log in</a>
      <a href="/register" class="btn btn-primary btn-sm">Get started</a>

      <button class="mkt-hamburger" onclick={() => mobileOpen = !mobileOpen} aria-label="Toggle menu" aria-expanded={mobileOpen}>
        {#if mobileOpen}
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
        {:else}
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="12" x2="21" y2="12"/><line x1="3" y1="18" x2="21" y2="18"/></svg>
        {/if}
      </button>
    </div>
  </div>
</nav>

<!-- ── Mobile Menu ─────────────────────────────────────────────── -->
<div class="mkt-mobile-menu" class:open={mobileOpen}>
  <a href="/#features" onclick={() => mobileOpen = false}>Features</a>
  <a href="/pricing" onclick={() => mobileOpen = false}>Pricing</a>
  <div class="mkt-mobile-ctas">
    <a href="/login" class="btn btn-secondary btn-lg" style="justify-content:center">Log in</a>
    <a href="/register" class="btn btn-primary btn-lg" style="justify-content:center">Get started</a>
  </div>
</div>

<!-- ── Page Content ────────────────────────────────────────────── -->
<main>
  {@render children()}
</main>

<!-- ── Footer ──────────────────────────────────────────────────── -->
<footer class="mkt-footer">
  <div class="mkt-container">
    <div class="footer-grid">
      <div class="footer-brand">
        <a href="/" class="mkt-logo">calyphant</a>
        <p>The workspace where PostgreSQL teams manage, query, and ship — without switching tabs.</p>
      </div>

      <div class="footer-col">
        <h6>Product</h6>
        <ul>
          <li><a href="/#features">Features</a></li>
          <li><a href="/pricing">Pricing</a></li>
        </ul>
      </div>

      <div class="footer-col">
        <h6>Resources</h6>
        <ul>
          <li><a href="/#how-it-works">How it works</a></li>
        </ul>
      </div>

      <div class="footer-col">
        <h6>Legal</h6>
        <ul>
          <li><a href="/terms">Terms of Service</a></li>
          <li><a href="/privacy">Privacy Policy</a></li>
        </ul>
      </div>
    </div>

    <div class="footer-bottom">
      <span>&copy; {currentYear} Calyphant. All rights reserved.</span>
    </div>
  </div>
</footer>
