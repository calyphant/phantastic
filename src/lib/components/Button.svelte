<!--
  Reusable Button component with variant, size, loading, and disabled states.
  Usage: <Button variant="primary" size="md" loading={saving} onclick={handleSave}>Save</Button>
-->
<script lang="ts">
  import type { Snippet } from 'svelte';

  type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';
  type ButtonSize = 'sm' | 'md' | 'lg';

  let {
    variant = 'primary',
    size = 'md',
    loading = false,
    disabled = false,
    type = 'button',
    onclick,
    children,
    ...restProps
  }: {
    variant?: ButtonVariant;
    size?: ButtonSize;
    loading?: boolean;
    disabled?: boolean;
    type?: 'button' | 'submit' | 'reset';
    onclick?: (e: MouseEvent) => void;
    children: Snippet;
    [key: string]: unknown;
  } = $props();

  const classes = $derived(
    `c-btn c-btn-${variant} c-btn-${size}${loading ? ' c-btn-loading' : ''}`
  );
</script>

<button
  class={classes}
  {type}
  disabled={disabled || loading}
  {onclick}
  {...restProps}
>
  {#if loading}
    <span class="c-btn-spinner" aria-hidden="true"></span>
  {/if}
  <span class="c-btn-label" class:c-btn-label-hidden={loading}>
    {@render children()}
  </span>
</button>

<style>
  .c-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    font-family: inherit;
    font-weight: 500;
    border: 1px solid transparent;
    border-radius: var(--radius-md, 8px);
    cursor: pointer;
    transition: all 0.15s ease;
    white-space: nowrap;
    position: relative;
    outline: none;
  }
  .c-btn:focus-visible {
    box-shadow: 0 0 0 2px var(--accent, #6366f1);
  }
  .c-btn:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }

  /* Sizes */
  .c-btn-sm { padding: 5px 12px; font-size: 0.75rem; }
  .c-btn-md { padding: 8px 16px; font-size: 0.8125rem; }
  .c-btn-lg { padding: 10px 20px; font-size: 0.875rem; }

  /* Variants */
  .c-btn-primary {
    background: var(--accent, #6366f1);
    color: white;
    border-color: var(--accent, #6366f1);
  }
  .c-btn-primary:hover:not(:disabled) {
    background: var(--accent-hover, #4f46e5);
    border-color: var(--accent-hover, #4f46e5);
  }

  .c-btn-secondary {
    background: var(--surface, #1e1e2e);
    color: var(--text-primary, #e0e0e0);
    border-color: var(--border, #333);
  }
  .c-btn-secondary:hover:not(:disabled) {
    background: var(--surface-hover, #2a2a3e);
    border-color: var(--border-hover, #555);
  }

  .c-btn-ghost {
    background: transparent;
    color: var(--text-secondary, #999);
    border-color: transparent;
  }
  .c-btn-ghost:hover:not(:disabled) {
    background: var(--surface-hover, rgba(255,255,255,0.05));
    color: var(--text-primary, #e0e0e0);
  }

  .c-btn-danger {
    background: var(--danger, #ef4444);
    color: white;
    border-color: var(--danger, #ef4444);
  }
  .c-btn-danger:hover:not(:disabled) {
    background: var(--danger-hover, #dc2626);
    border-color: var(--danger-hover, #dc2626);
  }

  /* Loading */
  .c-btn-loading { cursor: wait; }
  .c-btn-label-hidden { visibility: hidden; }

  .c-btn-spinner {
    position: absolute;
    width: 14px;
    height: 14px;
    border: 2px solid currentColor;
    border-right-color: transparent;
    border-radius: 50%;
    animation: btn-spin 0.5s linear infinite;
  }

  @keyframes btn-spin {
    to { transform: rotate(360deg); }
  }
</style>
