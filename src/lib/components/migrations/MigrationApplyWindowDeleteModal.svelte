<script lang="ts">
  import { onDestroy } from "svelte";
  import type { MigrationApplyWindowResponse } from "#lib/api/types.ts";
  import {
    APPLY_WINDOW_DAY_LABELS,
    createApplyWindowDeleteState,
    normalizeApplyWindowTime,
    type ApplyWindowClassifyFailure,
    type ApplyWindowDeleteFetcher,
    type ApplyWindowDeleteState,
  } from "#lib/stores/migrations/apply-window-modal-state.svelte.ts";

  interface Props {
    connectionId: string;
    window: MigrationApplyWindowResponse;
    fetch: ApplyWindowDeleteFetcher;
    classifyFailure: ApplyWindowClassifyFailure;
    onSuccess?: (windowId: string) => void;
    onNotFound?: (windowId: string) => void;
    onClose: () => void;
  }

  let { connectionId, window, fetch, classifyFailure, onSuccess, onNotFound, onClose }: Props =
    $props();

  // svelte-ignore state_referenced_locally
  const initialConnectionId = connectionId;
  // svelte-ignore state_referenced_locally
  const initialWindow = window;
  // svelte-ignore state_referenced_locally
  const initialFetch = fetch;
  // svelte-ignore state_referenced_locally
  const initialClassify = classifyFailure;

  const modalState: ApplyWindowDeleteState = createApplyWindowDeleteState({
    connectionId: initialConnectionId,
    window: initialWindow,
    fetch: initialFetch,
    classifyFailure: initialClassify,
    onSuccess: (id) => onSuccess?.(id),
  });

  onDestroy(() => modalState.dispose());

  function handleBackdrop(): void {
    if (modalState.snapshot.phase.kind === "submitting") return;
    handleCancel();
  }
  function handleCancel(): void {
    modalState.cancel();
    onClose();
  }

  const phase = $derived(modalState.snapshot.phase);
  const days = $derived(
    window.days_of_week.map((d) => APPLY_WINDOW_DAY_LABELS[d] ?? String(d)).join(", ")
  );
  const startShort = $derived(normalizeApplyWindowTime(window.start_time) ?? window.start_time);
  const endShort = $derived(normalizeApplyWindowTime(window.end_time) ?? window.end_time);

  // A `apply_window_not_found` here means someone else already removed the
  // window between open and confirm. Tell the outer page so it can refresh
  // the list and close this modal.
  $effect(() => {
    if (phase.kind === "error" && phase.failureType === "apply_window_not_found") {
      onNotFound?.(window.id);
    }
  });
</script>

<div
  class="wd-backdrop"
  role="presentation"
  tabindex="-1"
  onclick={handleBackdrop}
  onkeydown={(e) => e.key === "Escape" && handleBackdrop()}
>
  <div
    class="wd"
    role="alertdialog"
    aria-modal="true"
    aria-labelledby="wd-title"
    aria-describedby="wd-desc"
    tabindex="-1"
    onclick={(e) => e.stopPropagation()}
    onkeydown={(e) => e.stopPropagation()}
  >
    <header class="wd__header">
      <span class="wd__eyebrow">Delete apply window</span>
      <h2 id="wd-title">Delete "{window.name}"?</h2>
      <p id="wd-desc">
        This removes the window immediately. Migrations gated on it will apply outside its previous
        hours until you add a replacement.
      </p>
    </header>

    <dl class="wd__stats">
      <div>
        <dt>Timezone</dt>
        <dd>{window.timezone}</dd>
      </div>
      <div>
        <dt>Days</dt>
        <dd>{days}</dd>
      </div>
      <div>
        <dt>Hours</dt>
        <dd>{startShort}–{endShort}</dd>
      </div>
      <div>
        <dt>Risk levels</dt>
        <dd>
          {window.applies_to_risk_levels.length === 0
            ? "All"
            : window.applies_to_risk_levels.join(", ")}
        </dd>
      </div>
    </dl>

    {#if phase.kind === "error"}
      <section class="wd__notice wd__notice--error" role="alert">
        <h3>
          {phase.failureType === "apply_window_not_found"
            ? "Window no longer exists"
            : "Delete failed"}
        </h3>
        <p>
          {phase.failureType === "apply_window_not_found"
            ? "The list will refresh."
            : typeof phase.failure.error.detail === "string"
              ? phase.failure.error.detail
              : phase.failure.error.error}
        </p>
      </section>
    {/if}

    <footer class="wd__footer">
      {#if phase.kind === "deleted"}
        <button type="button" class="btn btn-primary" onclick={onClose}>Done</button>
      {:else}
        <button
          type="button"
          class="btn btn-ghost"
          onclick={handleCancel}
          disabled={phase.kind === "submitting"}
        >
          Cancel
        </button>
        <button
          type="button"
          class="btn btn-danger"
          disabled={!modalState.canSubmit}
          onclick={() => modalState.submit()}
        >
          {phase.kind === "submitting" ? "Deleting…" : "Delete window"}
        </button>
      {/if}
    </footer>
  </div>
</div>

<style>
  .wd-backdrop {
    position: fixed;
    inset: 0;
    background: color-mix(in oklab, black 50%, transparent);
    backdrop-filter: blur(3px);
    z-index: var(--z-modal);
    display: grid;
    place-items: center;
    padding: 1.25rem;
  }
  .wd {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-xl, 14px);
    box-shadow: var(--shadow-xl, 0 20px 40px -20px rgba(0, 0, 0, 0.35));
    width: min(460px, calc(100dvw - 2.5rem));
    padding: 1rem 1.125rem;
    display: grid;
    gap: 0.75rem;
    animation: wd-in 180ms cubic-bezier(0.2, 0.9, 0.3, 1);
  }
  @keyframes wd-in {
    from {
      opacity: 0;
      transform: translateY(6px) scale(0.98);
    }
    to {
      opacity: 1;
      transform: translateY(0) scale(1);
    }
  }
  .wd__header {
    display: grid;
    gap: 0.25rem;
  }
  .wd__eyebrow {
    display: inline-block;
    font-size: 0.6875rem;
    font-weight: 700;
    letter-spacing: 0.1em;
    text-transform: uppercase;
    color: var(--error);
  }
  .wd__header h2 {
    margin: 0;
    font-size: 1rem;
    font-weight: 700;
    color: var(--text-primary);
    letter-spacing: -0.01em;
  }
  .wd__header p {
    margin: 0.25rem 0 0;
    font-size: 0.8125rem;
    color: var(--text-secondary);
    line-height: 1.5;
  }
  .wd__stats {
    margin: 0;
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 0.375rem;
  }
  .wd__stats > div {
    padding: 0.375rem 0.5rem;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    border-radius: 6px;
    display: grid;
    gap: 2px;
  }
  .wd__stats dt {
    margin: 0;
    font-size: 0.625rem;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    color: var(--text-muted);
  }
  .wd__stats dd {
    margin: 0;
    font-size: 0.8125rem;
    color: var(--text-primary);
    font-variant-numeric: tabular-nums;
  }
  .wd__notice {
    padding: 0.5rem 0.75rem;
    border-radius: 8px;
    border: 1px solid color-mix(in oklab, var(--error) 40%, transparent);
    background: color-mix(in oklab, var(--error) 6%, var(--surface));
  }
  .wd__notice--error h3 {
    margin: 0 0 0.25rem;
    font-size: 0.8125rem;
    color: var(--error);
  }
  .wd__notice p {
    margin: 0;
    font-size: 0.75rem;
    color: var(--text-secondary);
  }
  .wd__footer {
    display: flex;
    justify-content: flex-end;
    gap: 0.5rem;
  }
</style>
