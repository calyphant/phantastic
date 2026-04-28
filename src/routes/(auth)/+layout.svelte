<!-- src/routes/(auth)/+layout.svelte -->
<script lang="ts">
  import { page } from '$app/stores';
  import ThemeToggle from '$lib/components/ui/ThemeToggle.svelte';
  import Toaster from '$lib/components/ui/Toaster.svelte';

  let { children } = $props();
</script>

<svelte:head>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin="anonymous" />
  <link
    href="https://fonts.googleapis.com/css2?family=Syne:wght@400;500;600;700;800&family=DM+Sans:ital,opsz,wght@0,9..40,300;0,9..40,400;0,9..40,500;0,9..40,600;1,9..40,400&display=swap"
    rel="stylesheet"
  />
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
        <rect width="28" height="28" rx="7" fill="#3b82f6"/>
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

  /* CSS custom props — dark defaults, light overrides via [data-theme="light"] */
  :global(:root) {
    --color-bg:             #070d1a;
    --color-surface:        #0d1828;
    --color-surface-raised: rgba(15, 23, 42, 0.7);
    --color-border:         #1a2744;
    --color-border-muted:   #0f1e35;
    --color-text-primary:   #f0f4ff;
    --color-text-secondary: #8ba0c4;
    --color-text-muted:     #4a6280;
    --color-input-bg:       rgba(10, 18, 35, 0.8);
    --color-accent:         #3b82f6;
    --color-accent-hover:   #2563eb;
    --color-accent-subtle:  rgba(59,130,246,0.08);
    --font-display:  'Syne', sans-serif;
    --font-body:     'DM Sans', sans-serif;
  }

  :global([data-theme="light"]) {
    --color-bg:             #f5f7ff;
    --color-surface:        #ffffff;
    --color-surface-raised: rgba(255,255,255,0.9);
    --color-border:         #dde4f0;
    --color-border-muted:   #e8edf8;
    --color-text-primary:   #0f172a;
    --color-text-secondary: #475569;
    --color-text-muted:     #94a3b8;
    --color-input-bg:       #ffffff;
    --color-accent:         #2563eb;
    --color-accent-hover:   #1d4ed8;
    --color-accent-subtle:  rgba(37,99,235,0.07);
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
  }
  .blob {
    position: absolute;
    border-radius: 50%;
    filter: blur(80px);
    opacity: 0.08;
  }
  :global([data-theme="light"]) .blob { opacity: 0.15; }

  .blob--1 {
    width: 600px; height: 600px;
    background: #3b82f6;
    top: -200px; left: -150px;
    animation: drift1 18s ease-in-out infinite alternate;
  }
  .blob--2 {
    width: 500px; height: 500px;
    background: #6366f1;
    bottom: -150px; right: -100px;
    animation: drift2 22s ease-in-out infinite alternate;
  }
  .blob--3 {
    width: 350px; height: 350px;
    background: #0ea5e9;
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
      linear-gradient(rgba(59,130,246,0.03) 1px, transparent 1px),
      linear-gradient(90deg, rgba(59,130,246,0.03) 1px, transparent 1px);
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
    font-family: var(--font-display);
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