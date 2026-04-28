<!-- src/lib/components/ui/RestoredBanner.svelte -->
<!--
  Brief "You're back online" banner that auto-dismisses.
  Place it inside your layout, above the main content area.

  Usage:
    <RestoredBanner bind:visible={showRestored} />
-->
<script lang="ts">
  import { onMount } from 'svelte';

  let { visible = $bindable(false) }: { visible?: boolean } = $props();
  let mounted = false;

  onMount(() => {
    mounted = true;

    return () => {
      mounted = false;
    };
  });

  $effect(() => {
    if (mounted && visible) {
      const t = setTimeout(() => { visible = false; }, 3500);
      return () => clearTimeout(t);
    }
  });
</script>

{#if visible}
  <div class="restored-banner" role="status" aria-live="polite">
    <span class="restored-dot"></span>
    <span>Connection restored — you're back online.</span>
    <button type="button" class="restored-close" onclick={() => (visible = false)} aria-label="Dismiss">✕</button>
  </div>
{/if}

<style>
  .restored-banner {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 0.5rem 1rem;
    background: var(--success-subtle, rgba(16,185,129,0.08));
    border-bottom: 1px solid var(--success-border, rgba(16,185,129,0.25));
    font-size: 0.8125rem;
    color: var(--success, #10b981);
    animation: slide-down 0.22s cubic-bezier(0.16,1,0.3,1) both;
  }

  @keyframes slide-down {
    from { opacity: 0; transform: translateY(-100%); }
    to   { opacity: 1; transform: translateY(0); }
  }

  .restored-dot {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: currentColor;
    flex-shrink: 0;
  }

  .restored-close {
    margin-left: auto;
    background: none;
    border: none;
    font-size: 0.6875rem;
    color: inherit;
    opacity: 0.6;
    cursor: pointer;
    padding: 2px 4px;
    line-height: 1;
  }

  .restored-close:hover { opacity: 1; }
</style>
