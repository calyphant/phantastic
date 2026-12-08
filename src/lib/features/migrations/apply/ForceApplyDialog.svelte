<script lang="ts">
  import ConfirmDialog from "#lib/components/confirm/ConfirmDialog.svelte";
  import { Label } from "#lib/components/ui/label/index.ts";
  import { Textarea } from "#lib/components/ui/textarea/index.ts";
  import { m } from "#paraglide/messages.js";

  // Force apply (Phase 6 task 30, D14): a second step, offered only after a refusal and only when
  // the row allows it for this role. The reason (1 to 2000 characters once trimmed) enables the
  // button; it goes to the server's force audit. Confirmation and backup steps that the
  // requirements ask for follow inside the same intent, through the flow's own steps.

  let {
    open = $bindable(false),
    target,
    onforce,
  }: {
    open?: boolean;
    target: string;
    onforce: (reason: string) => Promise<void>;
  } = $props();

  let reason = $state("");
  const trimmed = $derived(reason.trim());
  const valid = $derived(trimmed.length >= 1 && trimmed.length <= 2000);
  const id = $props.id();
  let field = $state<HTMLTextAreaElement | null>(null);
</script>

<ConfirmDialog
  bind:open
  title={m.migrations_force_title()}
  {target}
  consequence={m.migrations_force_consequence()}
  confirmLabel={m.migrations_force_action()}
  confirmDisabled={!valid}
  initialFocus={() => field}
  onConfirm={() => onforce(trimmed)}
>
  <div class="grid gap-1.5">
    <Label for={`${id}-reason`}>{m.migrations_force_reason()}</Label>
    <Textarea
      id={`${id}-reason`}
      bind:ref={field}
      bind:value={reason}
      maxlength={2000}
      rows={3}
      aria-describedby={`${id}-hint`}
      data-testid="force-reason"
    />
    <p id={`${id}-hint`} class="text-xs text-text-secondary">{m.migrations_force_reason_hint()}</p>
  </div>
</ConfirmDialog>
