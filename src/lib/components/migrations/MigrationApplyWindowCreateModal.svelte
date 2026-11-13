<script lang="ts">
  import { onDestroy } from "svelte";
  import type { MigrationApplyWindowResponse } from "#lib/api/types.ts";
  import {
    createApplyWindowCreateState,
    APPLY_WINDOW_DAY_LABELS,
    APPLY_WINDOW_RISK_LEVELS,
    type ApplyWindowClassifyFailure,
    type ApplyWindowCreateFetcher,
    type ApplyWindowCreateState,
  } from "#lib/stores/migrations/apply-window-modal-state.svelte.ts";

  interface Props {
    connectionId: string;
    fetch: ApplyWindowCreateFetcher;
    classifyFailure: ApplyWindowClassifyFailure;
    onSuccess?: (window: MigrationApplyWindowResponse) => void;
    onClose: () => void;
  }

  let { connectionId, fetch, classifyFailure, onSuccess, onClose }: Props = $props();

  // svelte-ignore state_referenced_locally
  const initialConnectionId = connectionId;
  // svelte-ignore state_referenced_locally
  const initialFetch = fetch;
  // svelte-ignore state_referenced_locally
  const initialClassify = classifyFailure;

  const modalState: ApplyWindowCreateState = createApplyWindowCreateState({
    connectionId: initialConnectionId,
    fetch: initialFetch,
    classifyFailure: initialClassify,
    onSuccess: (win) => onSuccess?.(win),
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

  function formatRiskLevel(level: string): string {
    return level
      .split("_")
      .map((w) => w[0].toUpperCase() + w.slice(1))
      .join(" ");
  }

  const phase = $derived(modalState.snapshot.phase);
  const input = $derived(modalState.snapshot.input);
  const errors = $derived(modalState.snapshot.errors);
</script>

<div
  class="win-modal-backdrop"
  role="presentation"
  tabindex="-1"
  onclick={handleBackdrop}
  onkeydown={(e) => e.key === "Escape" && handleBackdrop()}
>
  <div
    class="win-modal"
    role="dialog"
    aria-modal="true"
    aria-labelledby="win-create-title"
    tabindex="-1"
    onclick={(e) => e.stopPropagation()}
    onkeydown={(e) => e.stopPropagation()}
  >
    <header class="win-modal__header">
      <div>
        <span class="win-modal__eyebrow">New apply window</span>
        <h2 id="win-create-title" class="win-modal__title">Add apply window</h2>
        <p class="win-modal__subtitle">
          Restrict when risky migrations may apply. Times use the timezone below.
        </p>
      </div>
      <button
        type="button"
        class="win-modal__close"
        onclick={handleCancel}
        aria-label="Close"
        disabled={phase.kind === "submitting"}
      >
        <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <path
            d="M3 3l10 10M13 3L3 13"
            stroke="currentColor"
            stroke-width="1.5"
            stroke-linecap="round"
          />
        </svg>
      </button>
    </header>

    <div class="win-modal__body">
      {#if phase.kind === "success"}
        <section class="win-modal__notice win-modal__notice--success" role="status">
          <h3>Window created</h3>
          <p><code>{phase.window.name}</code> is now enforced.</p>
        </section>
      {:else}
        {#if phase.kind === "error"}
          <section class="win-modal__notice win-modal__notice--error" role="alert">
            <h3>
              {phase.failureType === "governance_policy_malformed"
                ? "Window is malformed"
                : phase.failureType === "insufficient_role"
                  ? "Insufficient role"
                  : "Save failed"}
            </h3>
            <p>
              {typeof phase.failure.error.detail === "string"
                ? phase.failure.error.detail
                : phase.failure.error.error}
            </p>
          </section>
        {/if}

        <label class="win-modal__field">
          <span class="win-modal__legend">Name</span>
          <input
            class="win-modal__input"
            type="text"
            autocomplete="off"
            spellcheck="false"
            value={input.name}
            oninput={(e) =>
              modalState.setInput({ name: (e.currentTarget as HTMLInputElement).value })}
            disabled={phase.kind === "submitting"}
          />
          {#if errors.name}<span class="win-modal__field-error">{errors.name}</span>{/if}
        </label>

        <div class="win-modal__field-row">
          <label class="win-modal__field">
            <span class="win-modal__legend">Timezone</span>
            <input
              class="win-modal__input"
              type="text"
              value={input.timezone}
              placeholder="UTC"
              oninput={(e) =>
                modalState.setInput({
                  timezone: (e.currentTarget as HTMLInputElement).value,
                })}
              disabled={phase.kind === "submitting"}
            />
            {#if errors.timezone}<span class="win-modal__field-error">{errors.timezone}</span>{/if}
          </label>

          <label class="win-modal__field">
            <span class="win-modal__legend">Scope</span>
            <select
              class="win-modal__input"
              value={input.connectionScope}
              onchange={(e) =>
                modalState.setInput({
                  connectionScope: (e.currentTarget as HTMLSelectElement).value as
                    "connection" | "workspace",
                })}
              disabled={phase.kind === "submitting"}
            >
              <option value="connection">This connection</option>
              <option value="workspace">Workspace-wide</option>
            </select>
          </label>
        </div>

        <div class="win-modal__field-row">
          <label class="win-modal__field">
            <span class="win-modal__legend">Start (HH:MM)</span>
            <input
              class="win-modal__input"
              type="time"
              value={input.startTime}
              onchange={(e) =>
                modalState.setInput({ startTime: (e.currentTarget as HTMLInputElement).value })}
              disabled={phase.kind === "submitting"}
            />
            {#if errors.startTime}<span class="win-modal__field-error">{errors.startTime}</span
              >{/if}
          </label>
          <label class="win-modal__field">
            <span class="win-modal__legend">End (HH:MM)</span>
            <input
              class="win-modal__input"
              type="time"
              value={input.endTime}
              onchange={(e) =>
                modalState.setInput({ endTime: (e.currentTarget as HTMLInputElement).value })}
              disabled={phase.kind === "submitting"}
            />
            {#if errors.endTime}<span class="win-modal__field-error">{errors.endTime}</span>{/if}
          </label>
        </div>

        <div class="win-modal__field">
          <span class="win-modal__legend">Days of week</span>
          <div class="win-modal__pillset" role="group" aria-label="Days of week">
            {#each APPLY_WINDOW_DAY_LABELS as label, i (i)}
              <button
                type="button"
                class="win-modal__pill"
                class:win-modal__pill--on={input.daysOfWeek.includes(i)}
                onclick={() => modalState.toggleDay(i)}
                disabled={phase.kind === "submitting"}
              >
                {label}
              </button>
            {/each}
          </div>
          {#if errors.daysOfWeek}<span class="win-modal__field-error">{errors.daysOfWeek}</span
            >{/if}
        </div>

        <div class="win-modal__field">
          <span class="win-modal__legend">Applies to risk levels</span>
          <div class="win-modal__pillset" role="group" aria-label="Risk levels">
            {#each APPLY_WINDOW_RISK_LEVELS as level (level)}
              <button
                type="button"
                class="win-modal__pill"
                class:win-modal__pill--on={input.appliesToRiskLevels.includes(level)}
                onclick={() => modalState.toggleRiskLevel(level)}
                disabled={phase.kind === "submitting"}
              >
                {formatRiskLevel(level)}
              </button>
            {/each}
          </div>
          <p class="win-modal__hint">
            Empty means the window applies to every migration risk level.
          </p>
        </div>

        <label class="win-modal__toggle">
          <input
            type="checkbox"
            checked={input.isActive}
            onchange={(e) =>
              modalState.setInput({
                isActive: (e.currentTarget as HTMLInputElement).checked,
              })}
            disabled={phase.kind === "submitting"}
          />
          <span>Active — enforce this window immediately</span>
        </label>
      {/if}
    </div>

    <footer class="win-modal__footer">
      {#if phase.kind === "success"}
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
          class="btn btn-primary"
          disabled={!modalState.canSubmit}
          onclick={() => modalState.submit()}
        >
          {phase.kind === "submitting" ? "Creating…" : "Create window"}
        </button>
      {/if}
    </footer>
  </div>
</div>

<style>
  .win-modal-backdrop {
    position: fixed;
    inset: 0;
    background: color-mix(in oklab, black 42%, transparent);
    backdrop-filter: blur(3px);
    z-index: var(--z-modal);
    display: grid;
    place-items: center;
    padding: 1.25rem;
  }
  .win-modal {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-xl, 14px);
    box-shadow: var(--shadow-xl, 0 20px 40px -20px rgba(0, 0, 0, 0.35));
    width: min(560px, calc(100dvw - 2.5rem));
    max-height: calc(100dvh - 2.5rem);
    display: flex;
    flex-direction: column;
    overflow: hidden;
    animation: win-in 180ms cubic-bezier(0.2, 0.9, 0.3, 1);
  }
  @keyframes win-in {
    from {
      opacity: 0;
      transform: translateY(6px) scale(0.98);
    }
    to {
      opacity: 1;
      transform: translateY(0) scale(1);
    }
  }
  .win-modal__header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 0.75rem;
    padding: 1rem 1.125rem 0.75rem;
    border-bottom: 1px solid var(--border);
  }
  .win-modal__eyebrow {
    display: inline-block;
    font-size: 0.6875rem;
    font-weight: 700;
    letter-spacing: 0.1em;
    text-transform: uppercase;
    color: var(--brand, var(--text-muted));
  }
  .win-modal__title {
    margin: 0.125rem 0 0;
    font-size: 1rem;
    font-weight: 700;
    color: var(--text-primary);
    letter-spacing: -0.01em;
  }
  .win-modal__subtitle {
    margin: 0.25rem 0 0;
    font-size: 0.75rem;
    color: var(--text-secondary);
  }
  .win-modal__close {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 26px;
    height: 26px;
    border-radius: 6px;
    border: none;
    background: transparent;
    color: var(--text-muted);
    cursor: pointer;
  }
  .win-modal__close:hover:not(:disabled) {
    background: var(--surface-subtle);
    color: var(--text-primary);
  }
  .win-modal__body {
    padding: 1rem 1.125rem;
    overflow-y: auto;
    display: grid;
    gap: 0.75rem;
  }
  .win-modal__field {
    display: grid;
    gap: 0.375rem;
  }
  .win-modal__field-row {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 0.5rem;
  }
  .win-modal__legend {
    font-size: 0.75rem;
    font-weight: 600;
    color: var(--text-secondary);
  }
  .win-modal__hint {
    margin: 0;
    font-size: 0.7rem;
    color: var(--text-muted);
  }
  .win-modal__input {
    font: inherit;
    padding: 0.5rem 0.625rem;
    border: 1px solid var(--border);
    background: var(--surface);
    color: var(--text-primary);
    border-radius: 6px;
  }
  .win-modal__input:focus {
    outline: 2px solid var(--brand, #6366f1);
    outline-offset: -1px;
  }
  .win-modal__field-error {
    font-size: 0.7rem;
    color: var(--error);
  }
  .win-modal__pillset {
    display: flex;
    gap: 0.375rem;
    flex-wrap: wrap;
  }
  .win-modal__pill {
    padding: 0.25rem 0.625rem;
    font-size: 0.75rem;
    font-weight: 500;
    border-radius: 6px;
    border: 1px solid var(--border);
    background: var(--surface);
    color: var(--text-secondary);
    cursor: pointer;
    font-family: inherit;
  }
  .win-modal__pill:hover:not(:disabled) {
    color: var(--text-primary);
    border-color: var(--border-strong);
  }
  .win-modal__pill--on {
    background: color-mix(in oklab, var(--brand, #6366f1) 12%, var(--surface));
    border-color: color-mix(in oklab, var(--brand, #6366f1) 50%, transparent);
    color: var(--brand, #6366f1);
  }
  .win-modal__pill:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
  .win-modal__toggle {
    display: inline-flex;
    align-items: center;
    gap: 0.5rem;
    font-size: 0.8125rem;
    color: var(--text-secondary);
  }
  .win-modal__notice {
    padding: 0.75rem 0.875rem;
    border-radius: 8px;
    border: 1px solid var(--border);
    background: var(--surface-subtle);
  }
  .win-modal__notice h3 {
    margin: 0 0 0.375rem;
    font-size: 0.875rem;
    color: var(--text-primary);
  }
  .win-modal__notice p {
    margin: 0.25rem 0 0;
    font-size: 0.8125rem;
    line-height: 1.5;
    color: var(--text-secondary);
  }
  .win-modal__notice--success {
    background: color-mix(in oklab, var(--success) 6%, var(--surface));
    border-color: color-mix(in oklab, var(--success) 40%, transparent);
  }
  .win-modal__notice--success h3 {
    color: var(--success);
  }
  .win-modal__notice--error {
    background: color-mix(in oklab, var(--error) 6%, var(--surface));
    border-color: color-mix(in oklab, var(--error) 40%, transparent);
  }
  .win-modal__notice--error h3 {
    color: var(--error);
  }
  .win-modal__notice code {
    font-family: var(--font-mono);
    font-size: 0.75rem;
  }
  .win-modal__footer {
    padding: 0.75rem 1.125rem;
    border-top: 1px solid var(--border);
    display: flex;
    justify-content: flex-end;
    gap: 0.5rem;
  }
</style>
