<!-- src/routes/(auth)/+layout.svelte -->
<script lang="ts">
  import { page } from '$app/stores';
  import ThemeToggle from '$lib/components/ui/ThemeToggle.svelte';
  import Toaster from '$lib/components/ui/Toaster.svelte';

  let { children } = $props();
</script>

<svelte:head>
</svelte:head>

<div class="auth-shell" data-path={$page.url.pathname}>
  <!-- Ambient background -->
  <div class="auth-shell__bg" aria-hidden="true">
    <div class="blob blob--1"></div>
    <div class="blob blob--2"></div>
    <div class="blob blob--3"></div>
    <div class="grid-overlay"></div>
  </div>

  <!-- Header strip -->
  <header class="auth-header">
    <a href="/" class="auth-header__brand" aria-label="Calyphant home">
      <svg width="28" height="28" viewBox="0 0 28 28" fill="none" aria-hidden="true">
        <rect width="28" height="28" rx="7" fill="var(--brand)"/>
        <path d="M8 14C8 10.686 10.686 8 14 8C16.093 8 17.933 9.06 19 10.667" stroke="white" stroke-width="2" stroke-linecap="round"/>
        <circle cx="14" cy="14" r="2.5" fill="white"/>
        <path d="M20 14C20 17.314 17.314 20 14 20C11.907 20 10.067 18.94 9 17.333" stroke="white" stroke-width="2" stroke-linecap="round"/>
      </svg>
      <span class="auth-header__wordmark">Calyphant</span>
    </a>
    <ThemeToggle size="sm" />
  </header>

  <!-- Main content -->
  <main class="auth-main">
    {@render children()}
  </main>

  <!-- Footer -->
  <footer class="auth-footer">
    <span>© {new Date().getFullYear()} Calyphant</span>
    <span class="auth-footer__sep">·</span>
    <a href="/privacy">Privacy</a>
    <span class="auth-footer__sep">·</span>
    <a href="/terms">Terms</a>
  </footer>
</div>

<Toaster />

<style>
  :global(*, *::before, *::after) { box-sizing: border-box; }

  :global(:root) {
    --color-bg: var(--bg);
    --color-surface: var(--surface);
    --color-surface-raised: color-mix(in srgb, var(--surface) 88%, transparent);
    --color-border: var(--border);
    --color-border-muted: color-mix(in srgb, var(--border) 70%, transparent);
    --color-text-primary: var(--text-primary);
    --color-text-secondary: var(--text-secondary);
    --color-text-muted: var(--text-muted);
    --color-input-bg: color-mix(in srgb, var(--surface) 92%, var(--bg));
    --color-accent: var(--brand);
    --color-accent-hover: var(--brand-hover);
    --color-accent-subtle: var(--brand-subtle);
    --font-display: var(--font-sans);
    --font-body: var(--font-sans);
  }

  :global(body) {
    margin: 0;
    font-family: var(--font-body);
    background: var(--color-bg);
    color: var(--color-text-primary);
    -webkit-font-smoothing: antialiased;
    transition: background 0.25s ease, color 0.25s ease;
  }

  .auth-shell {
    min-height: 100dvh;
    display: flex;
    flex-direction: column;
    position: relative;
    overflow: hidden;
  }

  /* Ambient blobs */
  .auth-shell__bg {
    position: fixed;
    inset: 0;
    z-index: 0;
    pointer-events: none;
    background: var(--color-bg);
  }
  .blob {
    position: absolute;
    border-radius: 50%;
    filter: blur(80px);
    opacity: 0.08;
  }
  :global([data-theme="light"]) .blob { opacity: 0.11; }

  .blob--1 {
    width: 600px; height: 600px;
    background: var(--brand);
    top: -200px; left: -150px;
    animation: drift1 18s ease-in-out infinite alternate;
  }
  .blob--2 {
    width: 500px; height: 500px;
    background: var(--dv-table);
    bottom: -150px; right: -100px;
    animation: drift2 22s ease-in-out infinite alternate;
  }
  .blob--3 {
    width: 350px; height: 350px;
    background: var(--dv-column);
    top: 50%; left: 55%;
    transform: translate(-50%, -50%);
    animation: drift3 14s ease-in-out infinite alternate;
  }

  @keyframes drift1 {
    from { transform: translate(0, 0) scale(1); }
    to   { transform: translate(60px, 40px) scale(1.1); }
  }
  @keyframes drift2 {
    from { transform: translate(0, 0); }
    to   { transform: translate(-50px, -30px) scale(1.08); }
  }
  @keyframes drift3 {
    from { transform: translate(-50%, -50%) scale(1); }
    to   { transform: translate(-50%, -50%) scale(1.15); }
  }

  /* Subtle grid */
  .grid-overlay {
    position: absolute;
    inset: 0;
    background-image:
      linear-gradient(color-mix(in srgb, var(--color-border) 45%, transparent) 1px, transparent 1px),
      linear-gradient(90deg, color-mix(in srgb, var(--color-border) 45%, transparent) 1px, transparent 1px);
    background-size: 32px 32px;
  }

  /* Header */
  .auth-header {
    position: relative;
    z-index: 10;
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 1.25rem 2rem;
  }

  .auth-header__brand {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    text-decoration: none;
    color: var(--color-text-primary);
  }

  .auth-header__wordmark {
    font-family: var(--font-mono);
    font-size: 1.0625rem;
    font-weight: 700;
    letter-spacing: -0.02em;
    color: var(--color-text-primary);
  }

  /* Main */
  .auth-main {
    position: relative;
    z-index: 10;
    flex: 1;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 2rem 1rem;
  }

  /* Footer */
  .auth-footer {
    position: relative;
    z-index: 10;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 0.5rem;
    padding: 1.25rem;
    font-size: 0.75rem;
    color: var(--color-text-muted);
  }

  .auth-footer a {
    color: var(--color-text-muted);
    text-decoration: none;
    transition: color 0.15s;
  }
  .auth-footer a:hover { color: var(--color-text-secondary); }
  .auth-footer__sep { opacity: 0.4; }
</style>
