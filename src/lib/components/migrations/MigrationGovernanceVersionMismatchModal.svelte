<script lang="ts">
  interface Props {
    /** The version currently displayed in the form when submit was attempted. */
    localVersion: number | null;
    /**
     * Detail message from the backend (`optimistic_concurrency_version_mismatch`
     * carries a human hint the API author wrote for this exact case).
     */
    reason: string | null;
    /**
     * Deterministic JSON dump of the user's attempted overrides. Copied
     * verbatim to the clipboard when the user picks the third escape.
     */
    attemptedJson: string;
    onReload: () => void | Promise<void>;
    onDiscard: () => void;
    onClose: () => void;
  }

  let { localVersion, reason, attemptedJson, onReload, onDiscard, onClose }: Props = $props();

  let copied = $state(false);
  let copying = $state(false);
  let reloading = $state(false);
  let copyError: string | null = $state(null);

  async function handleCopy(): Promise<void> {
    copyError = null;
    copying = true;
    try {
      if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(attemptedJson);
        copied = true;
      } else {
        copyError = "Clipboard is unavailable in this browser context.";
      }
    } catch (err) {
      copyError = err instanceof Error ? err.message : "Copy failed.";
    } finally {
      copying = false;
    }
  }

  async function handleReload(): Promise<void> {
    reloading = true;
    try {
      await onReload();
    } finally {
      reloading = false;
    }
  }

  function handleDiscardClick(): void {
    // Second confirmation gate per § 4.7.8: reloading is silent, but discard
    // walks over the user's edits and deserves a native confirm.
    if (
      typeof window !== "undefined" &&
      !window.confirm("Discard your unsaved policy changes? This cannot be undone.")
    ) {
      return;
    }
    onDiscard();
  }
</script>

<div
  class="gov-mismatch-backdrop"
  role="presentation"
  tabindex="-1"
  onclick={onClose}
  onkeydown={(e) => e.key === "Escape" && onClose()}
>
  <div
    class="gov-mismatch"
    role="alertdialog"
    aria-modal="true"
    aria-labelledby="gov-mismatch-title"
    aria-describedby="gov-mismatch-desc"
    tabindex="-1"
    onclick={(e) => e.stopPropagation()}
    onkeydown={(e) => e.stopPropagation()}
  >
    <header class="gov-mismatch__header">
      <span class="gov-mismatch__eyebrow">Policy conflict</span>
      <h2 id="gov-mismatch-title">Someone else changed this policy</h2>
      <p id="gov-mismatch-desc">
        Your edit was based on version
        <code>{localVersion ?? "?"}</code>, but the current policy has moved on. Reload to see the
        new version, then re-apply — or copy your changes so you don't lose them.
      </p>
      {#if reason}
        <p class="gov-mismatch__reason">{reason}</p>
      {/if}
    </header>

    <section class="gov-mismatch__body">
      <div class="gov-mismatch__escape">
        <h3>1. Reload the current policy</h3>
        <p>
          Fetches the latest version. Your pending edits stay in the form so you can review them
          against the new baseline before submitting again.
        </p>
        <button type="button" class="btn btn-primary" disabled={reloading} onclick={handleReload}>
          {reloading ? "Reloading…" : "Reload policy"}
        </button>
      </div>

      <div class="gov-mismatch__escape">
        <h3>2. Copy your changes to the clipboard</h3>
        <p>
          Saves your pending edits as JSON so you can paste them into a support ticket or into the
          reloaded form manually.
        </p>
        <div class="gov-mismatch__row">
          <button
            type="button"
            class="btn btn-ghost"
            disabled={copying || attemptedJson.length === 0}
            onclick={handleCopy}
          >
            {copying ? "Copying…" : copied ? "Copied ✓" : "Copy JSON"}
          </button>
          {#if copyError}
            <span class="gov-mismatch__inline-error" role="alert">{copyError}</span>
          {/if}
        </div>
        <pre class="gov-mismatch__json" aria-label="Attempted overrides">{attemptedJson}</pre>
      </div>

      <div class="gov-mismatch__escape gov-mismatch__escape--danger">
        <h3>3. Discard your changes</h3>
        <p>
          Drops your pending edits and closes this warning. The reloaded policy form will show only
          the current server values.
        </p>
        <button type="button" class="btn btn-danger" onclick={handleDiscardClick}>
          Discard changes
        </button>
      </div>
    </section>

    <footer class="gov-mismatch__footer">
      <button type="button" class="btn btn-ghost" onclick={onClose}>Dismiss</button>
    </footer>
  </div>
</div>

<style>
  .gov-mismatch-backdrop {
    position: fixed;
    inset: 0;
    background: color-mix(in oklab, black 55%, transparent);
    backdrop-filter: blur(4px);
    z-index: var(--z-modal);
    display: grid;
    place-items: center;
    padding: 1.5rem;
  }
  .gov-mismatch {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-xl, 14px);
    box-shadow: var(--shadow-xl, 0 20px 40px -20px rgba(0, 0, 0, 0.35));
    width: min(640px, calc(100dvw - 3rem));
    max-height: calc(100dvh - 3rem);
    display: flex;
    flex-direction: column;
    overflow: hidden;
    animation: gov-mismatch-in 200ms cubic-bezier(0.2, 0.9, 0.3, 1);
  }
  @keyframes gov-mismatch-in {
    from {
      opacity: 0;
      transform: translateY(-4px) scale(0.98);
    }
    to {
      opacity: 1;
      transform: translateY(0) scale(1);
    }
  }
  .gov-mismatch__header {
    padding: 1.25rem 1.5rem 0.75rem;
    border-bottom: 1px solid var(--border);
  }
  .gov-mismatch__eyebrow {
    display: inline-block;
    font-size: 0.6875rem;
    font-weight: 700;
    letter-spacing: 0.12em;
    text-transform: uppercase;
    color: var(--warning);
    margin-bottom: 0.25rem;
  }
  .gov-mismatch__header h2 {
    margin: 0 0 0.5rem;
    font-size: 1.125rem;
    font-weight: 700;
    color: var(--text-primary);
    letter-spacing: -0.01em;
  }
  .gov-mismatch__header p {
    margin: 0 0 0.5rem;
    font-size: 0.8125rem;
    color: var(--text-secondary);
    line-height: 1.5;
  }
  .gov-mismatch__header code {
    background: var(--surface-subtle);
    padding: 1px 5px;
    border-radius: 4px;
    font-family: var(--font-mono);
    font-size: 0.75rem;
  }
  .gov-mismatch__reason {
    font-size: 0.75rem !important;
    color: var(--text-muted) !important;
    font-style: italic;
  }
  .gov-mismatch__body {
    padding: 0.75rem 1.5rem;
    overflow-y: auto;
    display: grid;
    gap: 0.875rem;
  }
  .gov-mismatch__escape {
    border: 1px solid var(--border);
    border-radius: 8px;
    padding: 0.75rem 0.875rem;
    background: var(--surface);
    display: grid;
    gap: 0.5rem;
  }
  .gov-mismatch__escape--danger {
    border-color: color-mix(in oklab, var(--error) 35%, transparent);
    background: color-mix(in oklab, var(--error) 4%, var(--surface));
  }
  .gov-mismatch__escape h3 {
    margin: 0;
    font-size: 0.8125rem;
    font-weight: 600;
    color: var(--text-primary);
    letter-spacing: -0.005em;
  }
  .gov-mismatch__escape p {
    margin: 0;
    font-size: 0.75rem;
    color: var(--text-secondary);
    line-height: 1.45;
  }
  .gov-mismatch__row {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    flex-wrap: wrap;
  }
  .gov-mismatch__inline-error {
    font-size: 0.7rem;
    color: var(--error);
  }
  .gov-mismatch__json {
    margin: 0.25rem 0 0;
    padding: 0.5rem 0.625rem;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    border-radius: 6px;
    font-family: var(--font-mono);
    font-size: 0.6875rem;
    line-height: 1.5;
    color: var(--text-secondary);
    max-height: 8rem;
    overflow: auto;
    white-space: pre;
  }
  .gov-mismatch__footer {
    padding: 0.75rem 1.5rem;
    border-top: 1px solid var(--border);
    display: flex;
    justify-content: flex-end;
    gap: 0.5rem;
  }
</style>
