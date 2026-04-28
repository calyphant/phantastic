<!--
  ConfirmModal: two-phase destructive action confirmation.
  Shows generated SQL and requires explicit confirm.

  Usage:
    <ConfirmModal
      open={showConfirm}
      title="Drop table users?"
      description="This will permanently delete the table and all its data."
      sql={['DROP TABLE "public"."users" CASCADE;']}
      confirmLabel="Drop table"
      loading={dropping}
      onconfirm={handleDrop}
      oncancel={() => showConfirm = false}
    />
-->
<script lang="ts">
  let {
    open = false,
    title,
    description = '',
    sql = [],
    confirmLabel = 'Confirm',
    cancelLabel = 'Cancel',
    loading = false,
    variant = 'danger',
    onconfirm,
    oncancel,
  }: {
    open?: boolean;
    title: string;
    description?: string;
    sql?: string[];
    confirmLabel?: string;
    cancelLabel?: string;
    loading?: boolean;
    variant?: 'danger' | 'primary';
    onconfirm: () => void;
    oncancel: () => void;
  } = $props();

  function handleBackdrop(e: MouseEvent) {
    if ((e.target as HTMLElement).classList.contains('c-modal-overlay')) {
      oncancel();
    }
  }

  function handleKeydown(e: KeyboardEvent) {
    if (e.key === 'Escape') oncancel();
  }
</script>

{#if open}
  <div
    class="c-modal-overlay"
    onclick={handleBackdrop}
    onkeydown={handleKeydown}
    role="dialog"
    aria-modal="true"
    aria-labelledby="confirm-title"
    tabindex="-1"
  >
    <div class="c-modal">
      <h2 id="confirm-title" class="c-modal-title">{title}</h2>
      {#if description}
        <p class="c-modal-desc">{description}</p>
      {/if}

      {#if sql.length > 0}
        <div class="c-modal-sql">
          <span class="c-modal-sql-label">Generated SQL</span>
          <pre><code>{sql.join('\n')}</code></pre>
        </div>
      {/if}

      <div class="c-modal-actions">
        <button class="c-btn c-btn-ghost c-btn-md" onclick={oncancel} disabled={loading}>
          {cancelLabel}
        </button>
        <button
          class="c-btn c-btn-{variant} c-btn-md"
          onclick={onconfirm}
          disabled={loading}
        >
          {#if loading}
            <span class="c-btn-spinner" aria-hidden="true"></span>
          {/if}
          {confirmLabel}
        </button>
      </div>
    </div>
  </div>
{/if}

<style>
  .c-modal-overlay {
    position: fixed;
    inset: 0;
    z-index: 1000;
    display: flex;
    align-items: center;
    justify-content: center;
    background: rgba(0, 0, 0, 0.6);
    -webkit-backdrop-filter: blur(4px);
    backdrop-filter: blur(4px);
    padding: 24px;
  }
  .c-modal {
    background: var(--surface, #1e1e2e);
    border: 1px solid var(--border, #333);
    border-radius: var(--radius-lg, 12px);
    max-width: 480px;
    width: 100%;
    padding: 24px;
    box-shadow: 0 8px 32px rgba(0, 0, 0, 0.4);
  }
  .c-modal-title {
    font-size: 1.0625rem;
    font-weight: 700;
    color: var(--text-primary, #e0e0e0);
    margin: 0 0 6px;
  }
  .c-modal-desc {
    font-size: 0.8125rem;
    color: var(--text-secondary, #999);
    margin: 0 0 16px;
    line-height: 1.5;
  }
  .c-modal-sql {
    margin-bottom: 20px;
  }
  .c-modal-sql-label {
    display: block;
    font-size: 0.6875rem;
    font-weight: 600;
    color: var(--text-muted, #666);
    text-transform: uppercase;
    letter-spacing: 0.05em;
    margin-bottom: 6px;
  }
  .c-modal-sql pre {
    background: rgba(0, 0, 0, 0.3);
    border: 1px solid var(--border, #333);
    border-radius: var(--radius-md, 8px);
    padding: 12px;
    margin: 0;
    overflow-x: auto;
    font-size: 0.75rem;
    font-family: var(--font-mono, 'JetBrains Mono', monospace);
    color: var(--text-primary, #e0e0e0);
    line-height: 1.5;
  }
  .c-modal-actions {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
  }

  /* Shared btn styles (scoped fallback for when used without global CSS) */
  .c-btn {
    display: inline-flex; align-items: center; justify-content: center; gap: 6px;
    font-family: inherit; font-weight: 500; border: 1px solid transparent;
    border-radius: var(--radius-md, 8px); cursor: pointer; transition: all 0.15s ease;
    white-space: nowrap; position: relative; outline: none;
  }
  .c-btn:disabled { opacity: 0.5; cursor: not-allowed; }
  .c-btn-md { padding: 8px 16px; font-size: 0.8125rem; }
  .c-btn-ghost {
    background: transparent; color: var(--text-secondary, #999); border-color: transparent;
  }
  .c-btn-ghost:hover:not(:disabled) {
    background: var(--surface-hover, rgba(255,255,255,0.05));
    color: var(--text-primary, #e0e0e0);
  }
  .c-btn-danger {
    background: var(--danger, #ef4444); color: white; border-color: var(--danger, #ef4444);
  }
  .c-btn-danger:hover:not(:disabled) {
    background: var(--danger-hover, #dc2626); border-color: var(--danger-hover, #dc2626);
  }
  .c-btn-primary {
    background: var(--accent, #6366f1); color: white; border-color: var(--accent, #6366f1);
  }
  .c-btn-primary:hover:not(:disabled) {
    background: var(--accent-hover, #4f46e5); border-color: var(--accent-hover, #4f46e5);
  }
  .c-btn-spinner {
    position: absolute; width: 14px; height: 14px;
    border: 2px solid currentColor; border-right-color: transparent;
    border-radius: 50%; animation: modal-spin 0.5s linear infinite;
  }
  @keyframes modal-spin { to { transform: rotate(360deg); } }
</style>
