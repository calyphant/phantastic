<!--
  EmptyState: consistent empty/zero-state UI block.
  Usage:
    <EmptyState title="No connections yet" description="Add a PostgreSQL connection to get started.">
      <Button onclick={handleAdd}>Add connection</Button>
    </EmptyState>
-->
<script lang="ts">
  import type { Snippet } from 'svelte';

  let {
    title,
    description = '',
    icon,
    children,
  }: {
    title: string;
    description?: string;
    icon?: Snippet;
    children?: Snippet;
  } = $props();
</script>

<div class="c-empty">
  {#if icon}
    <div class="c-empty-icon" aria-hidden="true">{@render icon()}</div>
  {:else}
    <div class="c-empty-icon" aria-hidden="true">
      <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1" stroke-linecap="round" stroke-linejoin="round" opacity="0.35">
        <rect x="3" y="3" width="18" height="18" rx="2" ry="2"/><line x1="3" y1="9" x2="21" y2="9"/><line x1="9" y1="21" x2="9" y2="9"/>
      </svg>
    </div>
  {/if}
  <h3 class="c-empty-title">{title}</h3>
  {#if description}
    <p class="c-empty-desc">{description}</p>
  {/if}
  {#if children}
    <div class="c-empty-actions">{@render children()}</div>
  {/if}
</div>

<style>
  .c-empty {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    text-align: center;
    padding: 48px 24px;
    gap: 8px;
  }
  .c-empty-icon { color: var(--text-muted, #666); margin-bottom: 4px; }
  .c-empty-title {
    font-size: 0.9375rem;
    font-weight: 600;
    color: var(--text-primary, #e0e0e0);
    margin: 0;
  }
  .c-empty-desc {
    font-size: 0.8125rem;
    color: var(--text-secondary, #999);
    margin: 0;
    max-width: 360px;
    line-height: 1.5;
  }
  .c-empty-actions { margin-top: 12px; }
</style>
