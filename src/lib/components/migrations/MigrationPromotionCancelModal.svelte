<script lang="ts">
  import type {
    ApiFailure,
    ApiResult,
    MigrationPromotionRunResponse,
  } from "$lib/api/types";
  import type { MigrationRecoveryKey } from "$lib/stores/migrations/failure-recovery";

  interface Props {
    run: MigrationPromotionRunResponse;
    cancel: () => Promise<ApiResult<MigrationPromotionRunResponse> | null>;
    classifyFailure: (failure: ApiFailure) => MigrationRecoveryKey | "not_found";
    onSuccess?: (run: MigrationPromotionRunResponse) => void;
    onClose: () => void;
  }

  let { run, cancel, classifyFailure, onSuccess, onClose }: Props = $props();

  type Phase =
    | { kind: "idle" }
    | { kind: "submitting" }
    | { kind: "success"; run: MigrationPromotionRunResponse }
    | { kind: "error"; failureType: MigrationRecoveryKey | "not_found"; message: string };

  let phase = $state<Phase>({ kind: "idle" });

  function handleBackdrop(): void {
    if (phase.kind === "submitting") return;
    onClose();
  }

  async function handleConfirm(): Promise<void> {
    if (phase.kind === "submitting") return;
    phase = { kind: "submitting" };
    const result = await cancel();
    if (!result) {
      // Race: caller cleared the active run between confirm and dispatch.
      onClose();
      return;
    }
    if (result.ok) {
      phase = { kind: "success", run: result.data };
      onSuccess?.(result.data);
      return;
    }
    const failureType = classifyFailure(result);
    const message =
      typeof result.error.detail === "string"
        ? result.error.detail
        : (result.error.detail as { message?: string })?.message ?? result.error.error;
    phase = { kind: "error", failureType, message };
  }
</script>

<div
  class="cancel-backdrop"
  role="presentation"
  tabindex="-1"
  onclick={handleBackdrop}
  onkeydown={(e) => e.key === "Escape" && handleBackdrop()}
>
  <div
    class="cancel-modal"
    role="dialog"
    aria-modal="true"
    aria-labelledby="prom-cancel-title"
    tabindex="-1"
    onclick={(e) => e.stopPropagation()}
    onkeydown={(e) => e.stopPropagation()}
  >
    <header class="cancel-modal__header">
      <h2 id="prom-cancel-title" class="cancel-modal__title">Cancel promotion run?</h2>
      <p class="cancel-modal__subtitle">
        Current status: <code>{run.status}</code>. Cancellation is blocked for runs that
        already applied.
      </p>
    </header>

    <div class="cancel-modal__body">
      {#if phase.kind === "success"}
        <p class="cancel-modal__ok">Run cancelled.</p>
      {:else if phase.kind === "error"}
        <p class="cancel-modal__err">
          {phase.failureType === "insufficient_role"
            ? "You don't have permission to cancel this run."
            : phase.message}
        </p>
      {:else}
        <p>
          The target database was not modified by this run. Cancelling stops any pending
          steps and marks the run as <strong>cancelled</strong>.
        </p>
      {/if}
    </div>

    <footer class="cancel-modal__footer">
      {#if phase.kind === "success"}
        <button type="button" class="btn btn-primary" onclick={onClose}>Close</button>
      {:else}
        <button
          type="button"
          class="btn btn-secondary"
          onclick={onClose}
          disabled={phase.kind === "submitting"}
        >
          Keep run
        </button>
        <button
          type="button"
          class="btn btn-danger"
          onclick={() => void handleConfirm()}
          disabled={phase.kind === "submitting"}
        >
          {phase.kind === "submitting" ? "Cancelling…" : "Cancel run"}
        </button>
      {/if}
    </footer>
  </div>
</div>

<style>
  .cancel-backdrop {
    position: fixed;
    inset: 0;
    background: color-mix(in oklab, black 42%, transparent);
    backdrop-filter: blur(3px);
    z-index: var(--z-modal);
    display: grid;
    place-items: center;
    padding: 1.25rem;
  }
  .cancel-modal {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-xl, 14px);
    box-shadow: var(--shadow-xl, 0 20px 40px -20px rgba(0, 0, 0, 0.35));
    width: min(440px, calc(100dvw - 2.5rem));
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }
  .cancel-modal__header {
    padding: 1rem 1.125rem 0.5rem;
    border-bottom: 1px solid var(--border);
  }
  .cancel-modal__title {
    margin: 0;
    font-size: 1rem;
    font-weight: 700;
    color: var(--text-primary);
  }
  .cancel-modal__subtitle {
    margin: 0.25rem 0 0;
    font-size: 0.75rem;
    color: var(--text-secondary);
  }
  .cancel-modal__subtitle code {
    font-family: var(--font-mono);
    font-size: 0.7rem;
  }
  .cancel-modal__body {
    padding: 1rem 1.125rem;
    font-size: 0.8125rem;
    color: var(--text-secondary);
    line-height: 1.5;
  }
  .cancel-modal__body p {
    margin: 0;
  }
  .cancel-modal__ok {
    color: var(--success);
    font-weight: 600;
  }
  .cancel-modal__err {
    color: var(--error);
  }
  .cancel-modal__footer {
    padding: 0.75rem 1.125rem;
    border-top: 1px solid var(--border);
    display: flex;
    justify-content: flex-end;
    gap: 0.5rem;
  }
</style>
