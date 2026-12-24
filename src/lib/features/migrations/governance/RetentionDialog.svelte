<script lang="ts">
  import { toast } from "svelte-sonner";
  import {
    browserClient,
    migrationRefusal,
    newIdempotencyKey,
    updateEventRetention,
    updateForceAuditRetention,
    workspace,
    type ForceApplyAuditResponse,
  } from "#lib/api/index.ts";
  import * as Alert from "#lib/components/ui/alert/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { Checkbox } from "#lib/components/ui/checkbox/index.ts";
  import * as Dialog from "#lib/components/ui/dialog/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import { Label } from "#lib/components/ui/label/index.ts";
  import { errorText, presentError } from "#lib/features/errors/present.ts";
  import { createIntentMutation } from "#lib/features/query/intent-mutation.svelte.ts";
  import { m } from "#paraglide/messages.js";

  // Retention for one force audit or one governance event (Phase 6 tasks 55 and 79, D30): a
  // reason is required, and either a hold or a date — a hold wins over a date. The mutation
  // carries one idempotency key per intent, kept across a retry and renewed after success. The
  // two routes take the same body, so one dialog serves both; only the target and the title
  // differ.

  /** What the dialog retains: a force audit, or an event named by its label. */
  export type RetentionTarget =
    | { kind: "force-audit"; audit: ForceApplyAuditResponse }
    | { kind: "event"; event: { id: string; label: string } };

  let {
    workspaceId,
    connectionId,
    target,
    open,
    onOpenChange: setOpen,
  }: {
    workspaceId: string;
    connectionId: string;
    target: RetentionTarget;
    open: boolean;
    onOpenChange: (next: boolean) => void;
  } = $props();

  const id = $props.id();
  let reason = $state("");
  let hold = $state(true);
  let until = $state("");
  let error = $state<string | null>(null);
  let saved = $state(false);

  const retain = createIntentMutation(
    (
      body: { reason: string; retention_hold: boolean | null; retained_until: string | null },
      intent
    ) => {
      const key = intent.idempotencyKey ?? newIdempotencyKey();
      const client = browserClient(workspace(workspaceId));
      return target.kind === "force-audit"
        ? updateForceAuditRetention(client, connectionId, target.audit.id, {
            ...body,
            idempotency_key: key,
          })
        : updateEventRetention(client, connectionId, target.event.id, {
            ...body,
            idempotency_key: key,
          });
    },
    { idempotent: true }
  );

  const reasonValid = $derived(reason.trim().length >= 1 && reason.trim().length <= 1000);
  const problem = $derived(
    !reasonValid
      ? m.governance_force_retention_reason_hint()
      : !hold && until === ""
        ? m.governance_force_retention_until_hint()
        : null
  );

  // The dialog's own open-change: closing resets the form.
  function onOpenChange(next: boolean) {
    if (!next && retain.pending) return;
    setOpen(next);
    if (!next) {
      reason = "";
      hold = true;
      until = "";
      error = null;
      saved = false;
      retain.reset();
    }
  }

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    if (retain.pending || problem) return;
    error = null;
    try {
      await retain.submit({
        reason: reason.trim(),
        retention_hold: hold ? true : null,
        retained_until:
          !hold && until !== "" ? new Date(`${until}T00:00:00.000Z`).toISOString() : null,
      });
      saved = true;
      toast.success(m.governance_force_retention_saved());
    } catch (failure) {
      const refusal = migrationRefusal(failure);
      error =
        refusal?.message ??
        errorText(presentError(failure, {}, { operation: "mutation", fields: ["reason"] }));
    }
  }
</script>

<Dialog.Root bind:open={() => open, onOpenChange}>
  <Dialog.Content class="sm:max-w-lg">
    <Dialog.Header>
      <Dialog.Title>
        {target.kind === "force-audit"
          ? m.governance_force_retention_title()
          : m.migrations_activity_event_retention_title()}
      </Dialog.Title>
      <Dialog.Description>
        {target.kind === "force-audit" ? target.audit.reason : target.event.label}
      </Dialog.Description>
    </Dialog.Header>
    {#if saved}
      <p class="text-sm" data-testid="retention-saved">
        {m.governance_force_retention_saved()}
      </p>
      <Dialog.Footer>
        <Button onclick={() => onOpenChange(false)} data-testid="retention-done">
          {m.governance_adopt_done()}
        </Button>
      </Dialog.Footer>
    {:else}
      <form class="grid gap-4" onsubmit={submit}>
        <div class="grid gap-2">
          <Label for="{id}-reason">{m.governance_force_retention_reason()}</Label>
          <Input
            id="{id}-reason"
            bind:value={reason}
            maxlength={1000}
            data-testid="retention-reason"
          />
          <p class="text-xs text-text-secondary">{m.governance_force_retention_reason_hint()}</p>
        </div>
        <div class="flex items-center gap-2">
          <Checkbox id="{id}-hold" bind:checked={hold} data-testid="retention-hold" />
          <Label for="{id}-hold">{m.governance_force_retention_hold()}</Label>
        </div>
        <div class="grid gap-2">
          <Label for="{id}-until">{m.governance_force_retention_until()}</Label>
          <Input
            id="{id}-until"
            type="date"
            bind:value={until}
            disabled={hold}
            data-testid="retention-until"
          />
          <p class="text-xs text-text-secondary">{m.governance_force_retention_until_hint()}</p>
        </div>
        {#if error}
          <Alert.Root variant="destructive" data-testid="retention-error">
            <Alert.Title>{m.governance_force_retention_failed()}</Alert.Title>
            <Alert.Description>{error}</Alert.Description>
          </Alert.Root>
        {/if}
        {#if retain.pending}
          <p role="status" class="text-sm text-text-secondary" data-testid="retention-locked">
            {m.confirm_cannot_stop()}
          </p>
        {/if}
        <Dialog.Footer>
          <Button
            type="submit"
            disabled={retain.pending || problem !== null}
            aria-busy={retain.pending}
            data-testid="retention-submit"
          >
            {m.governance_force_retention_save()}
          </Button>
        </Dialog.Footer>
      </form>
    {/if}
  </Dialog.Content>
</Dialog.Root>
