<!-- src/lib/components/ui/Drawer.svelte -->
<script lang="ts">
  import type { Snippet } from "svelte";

  interface Props {
    open: boolean;
    title: string;
    subtitle?: string;
    width?: "md" | "lg" | "xl";
    onclose: () => void;
    header?: Snippet;
    body: Snippet;
    footer?: Snippet;
  }

  let { open, title, subtitle, width = "md", onclose, header, body, footer }: Props = $props();

  function handleKeydown(e: KeyboardEvent) {
    if (e.key === "Escape" && open) onclose();
  }
</script>

<svelte:window onkeydown={handleKeydown} />

{#if open}
  <div class="drawer-backdrop" role="presentation" onclick={onclose} aria-hidden="true"></div>
{/if}

<div
  class="drawer drawer--{width}"
  class:drawer--open={open}
  role="dialog"
  aria-modal="true"
  aria-label={title}
  inert={!open}
>
  <div class="drawer-inner">
    <div class="drawer-header">
      <div class="drawer-header__left">
        <div>
          <h2 class="drawer-title">{title}</h2>
          {#if subtitle}
            <p class="drawer-subtitle">{subtitle}</p>
          {/if}
        </div>
      </div>
      {#if header}
        <div class="drawer-header__extra">{@render header()}</div>
      {/if}
      <button class="close-btn" type="button" onclick={onclose} aria-label="Close panel">
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
          <path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" />
        </svg>
      </button>
    </div>

    <div class="drawer-body">
      {@render body()}
    </div>

    {#if footer}
      <div class="drawer-footer">
        {@render footer()}
      </div>
    {/if}
  </div>
</div>

<style>
  .drawer-backdrop {
    position: fixed;
    inset: 0;
    background: rgba(0, 0, 0, 0.3);
    z-index: var(--z-modal);
    backdrop-filter: blur(2px);
    animation: backdrop-in var(--duration-base) var(--ease-out) both;
  }

  @keyframes backdrop-in {
    from {
      opacity: 0;
    }
    to {
      opacity: 1;
    }
  }

  .drawer {
    position: fixed;
    top: 0;
    right: 0;
    bottom: 0;
    max-width: calc(100vw - 2rem);
    z-index: var(--z-modal);
    transform: translateX(100%);
    transition: transform var(--duration-slow) var(--ease-out);
    display: flex;
    flex-direction: column;
  }

  .drawer--md {
    width: 420px;
  }
  .drawer--lg {
    width: 560px;
  }
  .drawer--xl {
    width: 720px;
  }

  .drawer--open {
    transform: translateX(0);
  }

  .drawer-inner {
    display: flex;
    flex-direction: column;
    height: 100%;
    background: var(--surface);
    border-left: 1px solid var(--border);
    box-shadow: var(--shadow-xl);
    overflow: hidden;
  }

  .drawer-header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: var(--space-3);
    padding: var(--space-5) var(--space-5) var(--space-4);
    border-bottom: 1px solid var(--border);
    flex-shrink: 0;
    background: var(--surface);
  }

  .drawer-header__left {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    min-width: 0;
  }

  .drawer-header__extra {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    flex-shrink: 0;
  }

  .drawer-title {
    font-size: 0.9375rem;
    font-weight: 700;
    color: var(--text-primary);
    margin: 0;
    letter-spacing: -0.01em;
  }

  .drawer-subtitle {
    font-size: 0.75rem;
    color: var(--text-muted);
    margin: 1px 0 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .close-btn {
    width: 30px;
    height: 30px;
    border-radius: var(--radius-sm);
    background: none;
    border: none;
    color: var(--text-muted);
    cursor: pointer;
    display: flex;
    align-items: center;
    justify-content: center;
    transition:
      background var(--duration-fast) var(--ease-out),
      color var(--duration-fast) var(--ease-out);
    flex-shrink: 0;
  }

  .close-btn:hover {
    background: var(--surface-subtle);
    color: var(--text-primary);
  }

  .drawer-body {
    flex: 1;
    overflow-y: auto;
    padding: var(--space-4) var(--space-5) var(--space-5);
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
  }

  .drawer-footer {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: var(--space-2);
    padding: var(--space-3) var(--space-5);
    border-top: 1px solid var(--border);
    background: var(--surface-subtle);
    flex-shrink: 0;
  }
</style>
