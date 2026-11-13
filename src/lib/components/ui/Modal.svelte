<!-- src/lib/components/ui/Modal.svelte -->
<!-- Box/backdrop/animation come from the global .modal / .modal-header /
     .modal-body / .modal-footer classes in app.css (the single source of
     truth for modal styling, also used directly by ~10 other pages). This
     component only adds the backdrop dimmer, the close button, and the
     size variant. -->
<script lang="ts">
  import type { Snippet } from "svelte";

  interface Props {
    title: string;
    onclose: () => void;
    danger?: boolean;
    size?: "md" | "lg" | "xl";
    body: Snippet;
    footer?: Snippet;
  }

  let { title, onclose, danger = false, size = "md", body, footer }: Props = $props();
</script>

<div
  class="modal-backdrop"
  role="presentation"
  tabindex="-1"
  onclick={onclose}
  onkeydown={(e) => e.key === "Escape" && onclose()}
>
  <div
    class="modal modal--{size}"
    class:modal--danger={danger}
    role="dialog"
    aria-modal="true"
    tabindex="-1"
    onclick={(e) => e.stopPropagation()}
    onkeydown={(e) => e.stopPropagation()}
  >
    <div class="modal-header">
      <h2 class="modal__title">{title}</h2>
      <button class="icon-btn" onclick={onclose} type="button" aria-label="Close" title="Close">
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none"
          ><path
            d="M3 3l10 10M13 3L3 13"
            stroke="currentColor"
            stroke-width="1.4"
            stroke-linecap="round"
          /></svg
        >
      </button>
    </div>
    <div class="modal-body">
      {@render body()}
    </div>
    {#if footer}
      <div class="modal-footer">
        {@render footer()}
      </div>
    {/if}
  </div>
</div>

<style>
  .modal-backdrop {
    position: fixed;
    inset: 0;
    background: rgba(0, 0, 0, 0.4);
    z-index: var(--z-modal);
    backdrop-filter: blur(2px);
  }

  .modal--md {
    --modal-max-width: 640px;
  }
  .modal--lg {
    --modal-max-width: 960px;
  }
  .modal--xl {
    --modal-max-width: 1200px;
  }

  .modal__title {
    font-size: 0.9375rem;
    font-weight: 700;
    color: var(--text-primary);
    margin: 0;
  }

  .modal--danger .modal__title {
    color: var(--danger, var(--text-primary));
  }

  .modal-body {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
  }

  .icon-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 24px;
    height: 24px;
    border-radius: var(--radius-md);
    border: none;
    background: transparent;
    color: var(--text-muted);
    cursor: pointer;
  }

  .icon-btn:hover {
    background: var(--surface-subtle);
    color: var(--text-primary);
  }
</style>
