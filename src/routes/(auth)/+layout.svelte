<!-- src/routes/(auth)/+layout.svelte -->
<script lang="ts">
  import type { Snippet } from "svelte";

  let { children }: { children: Snippet } = $props();
</script>

<div class="min-h-screen bg-bg flex flex-col" style="font-family: var(--font-sans)">
  <!-- Subtle grid bg -->
  <div class="pointer-events-none fixed inset-0 z-0" style="background-image: linear-gradient(color-mix(in srgb, var(--border) 60%, transparent) 1px, transparent 1px), linear-gradient(90deg, color-mix(in srgb, var(--border) 60%, transparent) 1px, transparent 1px); background-size: 40px 40px; opacity: 0.3;"></div>

  <!-- Top nav -->
  <header class="relative z-10 w-full border-b border-border/50 bg-bg/80" style="backdrop-filter: blur(12px);">
    <div class="max-w-6xl mx-auto px-5 sm:px-8 h-14 flex items-center justify-between">
      <a href="/" class="flex items-center gap-2 no-underline group">
        <div class="w-6 h-6 rounded-md bg-brand flex items-center justify-center transition-transform duration-150 group-hover:scale-105 shrink-0">
          <svg width="14" height="14" viewBox="0 0 28 28" fill="none">
            <path d="M8 14C8 10.686 10.686 8 14 8C16.093 8 17.933 9.06 19 10.667" stroke="white" stroke-width="2" stroke-linecap="round"/>
            <circle cx="14" cy="14" r="2.5" fill="white"/>
            <path d="M20 14C20 17.314 17.314 20 14 20C11.907 20 10.067 18.94 9 17.333" stroke="white" stroke-width="2" stroke-linecap="round"/>
          </svg>
        </div>
        <span class="font-semibold text-text-primary text-[14px]" style="font-family: var(--font-mono)">Calyphant</span>
      </a>

      <div class="flex items-center gap-2 text-sm">
        <a href="/pricing" class="text-text-muted hover:text-text-secondary no-underline transition-colors hidden sm:block">Pricing</a>
      </div>
    </div>
  </header>

  <!-- Content -->
  <main class="relative z-10 flex-1 flex items-center justify-center px-4 py-12">
    {@render children()}
  </main>

  <!-- Footer -->
  <footer class="relative z-10 border-t border-border/50 py-5 px-5 sm:px-8">
    <div class="max-w-6xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-3">
      <p class="text-xs text-text-muted">© {new Date().getFullYear()} Calyphant</p>
      <div class="flex items-center gap-4">
        <a href="/privacy" class="text-xs text-text-muted hover:text-text-secondary no-underline transition-colors">Privacy</a>
        <a href="/terms" class="text-xs text-text-muted hover:text-text-secondary no-underline transition-colors">Terms</a>
        <a href="mailto:hello@calyphant.com" class="text-xs text-text-muted hover:text-text-secondary no-underline transition-colors">Help</a>
      </div>
    </div>
  </footer>
</div>