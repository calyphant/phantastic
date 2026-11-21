<script lang="ts">
  import TypedConfirmDialog from "#lib/components/typed-confirm/TypedConfirmDialog.svelte";
  import ConfirmDialog from "./ConfirmDialog.svelte";

  let {
    typed = false,
    expected = "Users",
    onConfirm,
  }: {
    typed?: boolean;
    expected?: string;
    onConfirm: (signal: AbortSignal) => Promise<void> | void;
  } = $props();

  let open = $state(false);
</script>

<button type="button" onclick={() => (open = true)}>Delete table</button>
<p data-testid="open">{open}</p>
{#if typed}
  <TypedConfirmDialog
    bind:open
    title="Drop this table?"
    target="public.Users"
    consequence="Every row is deleted. This cannot be undone."
    confirmLabel="Drop table"
    {expected}
    {onConfirm}
  />
{:else}
  <ConfirmDialog
    bind:open
    title="Delete this backup?"
    target="nightly-2026-11-20"
    consequence="The file is removed from storage. This cannot be undone."
    confirmLabel="Delete backup"
    {onConfirm}
  />
{/if}
