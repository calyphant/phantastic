<script lang="ts">
  import { createCalyphantApi, type BackupsApi } from "$lib/api";
  import { readAccessToken } from "$lib/utils/auth-cookies";
  import { toast } from "$lib/stores/toast.svelte";
  import { workspaceScopedStatusMessage } from "$lib/utils/workspace-api-errors";

  interface Props {
    api?: BackupsApi;
    connectionId: string;
    backupId: string;
    backupLabel: string;
    onClose: () => void;
    onDeleted: (backupId: string) => void;
  }

  let { api, connectionId, backupId, backupLabel, onClose, onDeleted }: Props = $props();

  const client: BackupsApi = $derived(
    api ?? createCalyphantApi({ getAccessToken: () => readAccessToken() }).engine.backups
  );

  type Phase = "confirm" | "deleting" | "failed";
  let phase = $state<Phase>("confirm");
  let failureMessage = $state("");
  let attempts = $state(0);
  let controller: AbortController | null = null;

  async function remove() {
    if (phase === "deleting") return;
    phase = "deleting";
    failureMessage = "";
    attempts += 1;
    controller?.abort();
    controller = new AbortController();
    try {
      const res = await client.deleteBackup(connectionId, backupId, undefined, controller.signal);
      if (res.ok) {
        toast.success("Backup deleted", `"${backupLabel}" and its stored parts are gone.`);
        onDeleted(backupId);
        return;
      }
      const kind = client.classifyFailure(res);
      if (kind === "storage_delete_failed") {
        // Record preserved server-side — the only correct move is a retry.
        phase = "failed";
        failureMessage =
          res.error.error ||
          "Storage is unreachable; the backup record was preserved. Retry once storage is reachable.";
      } else if (kind === "tier_forbidden") {
        phase = "failed";
        failureMessage = "Deleting backups requires an admin role in this workspace.";
      } else {
        const scoped = workspaceScopedStatusMessage(res.meta.status);
        phase = "failed";
        failureMessage = scoped?.message ?? res.error.error ?? "Couldn't delete this backup.";
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        phase = "confirm";
        return;
      }
      phase = "failed";
      failureMessage = "Network error. The backup was not deleted.";
    } finally {
      controller = null;
    }
  }

  function cancel() {
    controller?.abort();
    onClose();
  }
</script>

<div class="overlay" role="dialog" aria-modal="true" aria-label="Delete backup">
  <div class="dialog">
    <div class="dialog__head">
      <div class="dialog__icon dialog__icon--error">
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <path
            d="M6 2h4M2 4h12M5 4v9a1 1 0 0 0 1 1h4a1 1 0 0 0 1-1V4"
            stroke="var(--error)"
            stroke-width="1.3"
            stroke-linecap="round"
            stroke-linejoin="round"
          />
        </svg>
      </div>
      <h3 class="dialog__title">Delete backup?</h3>
    </div>
    <div class="dialog__body">
      <p class="dialog__desc">
        <strong class="mono">"{backupLabel}"</strong> and every one of its stored parts will be permanently
        deleted. This is irreversible.
      </p>
      {#if phase === "failed"}
        <div class="inline-error" role="alert">{failureMessage}</div>
      {/if}
    </div>
    <div class="dialog__footer">
      <button class="btn-ghost" onclick={cancel} disabled={phase === "deleting"}>Cancel</button>
      <button class="btn-danger" onclick={remove} disabled={phase === "deleting"}>
        {#if phase === "deleting"}
          <span class="spin-xs" aria-hidden="true"></span>
          Deleting…
        {:else if phase === "failed" && attempts > 0}
          Retry delete
        {:else}
          Delete backup
        {/if}
      </button>
    </div>
  </div>
</div>

<style>
  .overlay {
    position: fixed;
    inset: 0;
    background: rgba(0, 0, 0, 0.5);
    z-index: 500;
    display: flex;
    align-items: center;
    justify-content: center;
    backdrop-filter: blur(3px);
  }
  .dialog {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-xl);
    box-shadow: var(--shadow-xl);
    width: min(440px, calc(100vw - 2rem));
    overflow: hidden;
    animation: bk-dialog-in 0.2s cubic-bezier(0.16, 1, 0.3, 1) both;
  }
  @keyframes bk-dialog-in {
    from {
      opacity: 0;
      transform: translateY(10px) scale(0.97);
    }
    to {
      opacity: 1;
      transform: translateY(0) scale(1);
    }
  }
  .dialog__head {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    padding: 1rem 1.25rem;
    border-bottom: 1px solid var(--border);
    background: var(--surface-subtle);
  }
  .dialog__icon {
    width: 30px;
    height: 30px;
    border-radius: 7px;
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }
  .dialog__icon--error {
    background: var(--error-subtle);
    border: 1px solid var(--error-border);
  }
  .dialog__title {
    font-size: 0.9375rem;
    font-weight: 700;
    color: var(--text-primary);
    margin: 0;
  }
  .dialog__body {
    padding: 1.25rem;
    display: flex;
    flex-direction: column;
    gap: 0.875rem;
  }
  .dialog__desc {
    font-size: 0.875rem;
    color: var(--text-secondary);
    margin: 0;
    line-height: 1.5;
  }
  .mono {
    font-family: var(--font-mono);
  }
  .inline-error {
    font-size: 0.8125rem;
    color: var(--error);
    padding: 0.5rem 0.75rem;
    background: var(--error-subtle);
    border: 1px solid var(--error-border);
    border-radius: var(--radius-md);
  }
  .dialog__footer {
    display: flex;
    justify-content: flex-end;
    gap: 0.5rem;
    padding: 0.875rem 1.25rem;
    border-top: 1px solid var(--border);
    background: var(--surface-subtle);
  }
  .btn-ghost {
    display: inline-flex;
    align-items: center;
    padding: 0.4375rem 0.875rem;
    background: none;
    color: var(--text-secondary);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    font-size: 0.8125rem;
    font-weight: 500;
    cursor: pointer;
    font-family: var(--font-sans);
  }
  .btn-ghost:hover:not(:disabled) {
    color: var(--text-primary);
  }
  .btn-ghost:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
  .btn-danger {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 0.5rem 1rem;
    background: var(--error);
    color: #fff;
    border: none;
    border-radius: var(--radius-md);
    font-size: 0.8125rem;
    font-weight: 600;
    cursor: pointer;
    font-family: var(--font-sans);
  }
  .btn-danger:hover:not(:disabled) {
    filter: brightness(1.08);
  }
  .btn-danger:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
  .spin-xs {
    display: inline-block;
    width: 12px;
    height: 12px;
    border: 1.5px solid rgba(255, 255, 255, 0.3);
    border-top-color: #fff;
    border-radius: 50%;
    animation: bk-spin 0.6s linear infinite;
  }
  @keyframes bk-spin {
    to {
      transform: rotate(360deg);
    }
  }
</style>
