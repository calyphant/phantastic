<!-- src/lib/components/ui/Toaster.svelte -->
<script lang="ts">
  import { toast } from '$lib/stores/toast.svelte';
  import { CheckCircle2, XCircle, AlertTriangle, Info, X } from '@lucide/svelte';

  const icons = {
    success: CheckCircle2,
    error: XCircle,
    warning: AlertTriangle,
    info: Info,
  } as const;
</script>

<div class="toaster" aria-live="polite" aria-atomic="false">
  {#each toast.toasts as t (t.id)}
    {@const Icon = icons[t.type]}
    <div class="toast toast--{t.type}" role="alert">
      <span class="toast__icon">
        <Icon size={18} />
      </span>
      <div class="toast__body">
        <p class="toast__title">{t.title}</p>
        {#if t.message}
          <p class="toast__message">{t.message}</p>
        {/if}
      </div>
      <button
        type="button"
        class="toast__close"
        onclick={() => toast.remove(t.id)}
        aria-label="Dismiss"
      >
        <X size={14} />
      </button>
      <!-- Progress bar if duration set -->
      {#if t.duration && t.duration > 0}
        <span
          class="toast__bar"
          style="animation-duration: {t.duration}ms"
        ></span>
      {/if}
    </div>
  {/each}
</div>

<style>
  .toaster {
    position: fixed;
    bottom: 1.5rem;
    right: 1.5rem;
    z-index: 9999;
    display: flex;
    flex-direction: column;
    gap: 0.625rem;
    max-width: 22rem;
    width: 100%;
    pointer-events: none;
  }

  .toast {
    position: relative;
    display: flex;
    align-items: flex-start;
    gap: 0.625rem;
    padding: 0.875rem 1rem;
    border-radius: 10px;
    border: 1px solid;
    overflow: hidden;
    pointer-events: all;
    backdrop-filter: blur(12px);
    box-shadow:
      0 4px 6px -1px rgba(0,0,0,0.1),
      0 2px 4px -1px rgba(0,0,0,0.06),
      0 0 0 1px rgba(255,255,255,0.05);
    animation: slide-in 0.25s cubic-bezier(0.16, 1, 0.3, 1) both;
  }

  @keyframes slide-in {
    from { transform: translateX(110%); opacity: 0; }
    to   { transform: translateX(0);    opacity: 1; }
  }

  /* Type colors */
  .toast--success {
    background: color-mix(in srgb, #10b981 8%, var(--color-surface, #1a1a2e));
    border-color: color-mix(in srgb, #10b981 30%, transparent);
  }
  .toast--success .toast__icon { color: #10b981; }

  .toast--error {
    background: color-mix(in srgb, #ef4444 8%, var(--color-surface, #1a1a2e));
    border-color: color-mix(in srgb, #ef4444 30%, transparent);
  }
  .toast--error .toast__icon { color: #ef4444; }

  .toast--warning {
    background: color-mix(in srgb, #f59e0b 8%, var(--color-surface, #1a1a2e));
    border-color: color-mix(in srgb, #f59e0b 30%, transparent);
  }
  .toast--warning .toast__icon { color: #f59e0b; }

  .toast--info {
    background: color-mix(in srgb, #3b82f6 8%, var(--color-surface, #1a1a2e));
    border-color: color-mix(in srgb, #3b82f6 30%, transparent);
  }
  .toast--info .toast__icon { color: #3b82f6; }

  .toast__icon {
    flex-shrink: 0;
    margin-top: 1px;
  }

  .toast__body {
    flex: 1;
    min-width: 0;
  }

  .toast__title {
    font-size: 0.8125rem;
    font-weight: 600;
    line-height: 1.3;
    color: var(--color-text-primary, #f1f5f9);
    margin: 0;
  }

  .toast__message {
    font-size: 0.75rem;
    color: var(--color-text-secondary, #94a3b8);
    margin: 0.2rem 0 0;
    line-height: 1.4;
  }

  .toast__close {
    flex-shrink: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    width: 20px;
    height: 20px;
    border-radius: 4px;
    border: none;
    background: transparent;
    color: var(--color-text-secondary, #64748b);
    cursor: pointer;
    transition: background 0.15s, color 0.15s;
    margin-top: 1px;
  }

  .toast__close:hover {
    background: rgba(255,255,255,0.08);
    color: var(--color-text-primary, #f1f5f9);
  }

  /* Shrinking progress bar */
  .toast__bar {
    position: absolute;
    bottom: 0;
    left: 0;
    height: 2px;
    width: 100%;
    border-radius: 0 0 10px 10px;
    transform-origin: left;
    animation: shrink linear both;
  }
  .toast--success .toast__bar { background: #10b981; }
  .toast--error   .toast__bar { background: #ef4444; }
  .toast--warning .toast__bar { background: #f59e0b; }
  .toast--info    .toast__bar { background: #3b82f6; }

  @keyframes shrink {
    from { transform: scaleX(1); }
    to   { transform: scaleX(0); }
  }
</style>