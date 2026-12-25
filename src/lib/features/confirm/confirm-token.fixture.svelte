<script lang="ts">
  import ConfirmTokenDialog from "./ConfirmTokenDialog.svelte";
  import type { Challenge } from "./confirm-token.svelte.ts";

  let {
    challenge,
    expected,
    reopened = false,
    onConfirm,
    onExpire,
  }: {
    challenge: Challenge;
    expected?: string;
    reopened?: boolean;
    onConfirm: (token: string, signal: AbortSignal) => Promise<void>;
    onExpire?: () => void;
  } = $props();

  let dialog = $state<ReturnType<typeof ConfirmTokenDialog>>();
  let sql = $state("DELETE FROM orders");
</script>

<button type="button" onclick={() => dialog?.ask(challenge, { reopened })}>Run</button>
<button type="button" onclick={() => (sql = "DELETE FROM orders WHERE id = 1")}>Edit</button>
<ConfirmTokenDialog
  bind:this={dialog}
  title="Run this statement?"
  target="orders"
  consequence="It changes many rows."
  confirmLabel="Run anyway"
  {sql}
  {expected}
  inputKey={sql}
  {onConfirm}
  {onExpire}
/>
