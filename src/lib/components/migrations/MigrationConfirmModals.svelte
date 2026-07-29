<script lang="ts">
  import type { MigrationApplyFlowAction } from "$lib/stores/migrations/apply-flow.svelte";
  import type { MigrationBackendBlocker } from "$lib/stores/migrations/context";
  import MigrationApplyBlockerPanel from "./MigrationApplyBlockerPanel.svelte";

  let {
    open = false,
    action,
    pending = false,
    disabledReason = null,
    blocker = null,
    backupId = "",
    forceReason = "",
    onBackupChange = undefined,
    onForceReasonChange = undefined,
    onConfirm,
    onCancel,
    onBlockerAction = undefined,
  }: {
    open?: boolean;
    action: MigrationApplyFlowAction;
    pending?: boolean;
    disabledReason?: string | null;
    blocker?: MigrationBackendBlocker | null;
    backupId?: string;
    forceReason?: string;
    onBackupChange?: ((value: string) => void) | undefined;
    onForceReasonChange?: ((value: string) => void) | undefined;
    onConfirm: () => Promise<void> | void;
    onCancel: () => void;
    onBlockerAction?: ((action: string) => void) | undefined;
  } = $props();
  const needsForceReason = $derived(action === "apply" || action === "apply-all");
  const forceInvalid = $derived(
    needsForceReason && forceReason.trim().length > 0 && forceReason.trim().length < 10
  );
  const disabled = $derived(pending || Boolean(disabledReason) || forceInvalid);
</script>

{#if open}
  <div class="confirm" role="dialog" aria-modal="true" aria-labelledby="migration-confirm-title">
    <h2 id="migration-confirm-title">Confirm {action.replace("-", " ")}</h2>
    <p>
      This action will refresh from the backend after completion and is guarded against
      duplicate-submit.
    </p>
    <label for="backup-id">Backup ID</label><input
      id="backup-id"
      value={backupId}
      oninput={(e) => onBackupChange?.(e.currentTarget.value)}
      placeholder="Required only when backend asks"
    />
    {#if needsForceReason}<label for="force-reason">Force apply reason</label><textarea
        id="force-reason"
        value={forceReason}
        oninput={(e) => onForceReasonChange?.(e.currentTarget.value)}
        aria-invalid={forceInvalid}></textarea>{/if}
    {#if disabledReason}<p role="alert">{disabledReason}</p>{/if}
    {#if forceInvalid}<p role="alert">Force reason must be at least 10 characters.</p>{/if}
    <MigrationApplyBlockerPanel {blocker} onAction={onBlockerAction} />
    <footer>
      <button type="button" onclick={onCancel}>Cancel</button><button
        type="button"
        onclick={onConfirm}
        {disabled}>{pending ? "Working…" : `Confirm ${action}`}</button
      >
    </footer>
  </div>
{/if}

<style>
  .confirm {
    display: grid;
    gap: 0.75rem;
    border: 1px solid #dbe3ef;
    border-radius: 1rem;
    padding: 1rem;
    background: white;
  }
  h2,
  p {
    margin: 0;
  }
  label {
    font-weight: 650;
  }
  input,
  textarea,
  button {
    border: 1px solid #cbd5e1;
    border-radius: 0.65rem;
    padding: 0.55rem 0.75rem;
  }
  footer {
    display: flex;
    justify-content: end;
    gap: 0.5rem;
  }
</style>
