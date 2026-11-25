<script lang="ts">
  import { useQueryClient } from "@tanstack/svelte-query";
  import { toast } from "svelte-sonner";
  import {
    browserClient,
    isApiError,
    reonboardBaseline,
    workspace,
    type ConnectionResponse,
  } from "#lib/api/index.ts";
  import Section from "#lib/components/page/Section.svelte";
  import TypedConfirmDialog from "#lib/components/typed-confirm/TypedConfirmDialog.svelte";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { Label } from "#lib/components/ui/label/index.ts";
  import { Textarea } from "#lib/components/ui/textarea/index.ts";
  import { m } from "#paraglide/messages.js";
  import { connectionErrorText, reportConnectionError } from "../messages.ts";
  import { refetchConnection, storeConnection } from "./store.ts";

  // Re-onboard (task 35, D9): destroys the migration history and takes a fresh baseline. Owner
  // and admin, a written reason (8 to 2000 characters with something besides spaces), then the
  // connection's name typed exactly. The `409` is in the domain doc but not in the schema, so its
  // body is never read: the connection is fetched again (and stored, so the list and the board
  // follow) and its `baseline_state.last_error` says why.

  let { connection }: { connection: ConnectionResponse } = $props();

  const id = $props.id();
  const queryClient = useQueryClient();
  const MIN = 8;
  const MAX = 2000;
  let reason = $state("");
  let reasonError = $state<string | null>(null);
  let open = $state(false);
  let problem = $state<string | null>(null);
  let failure = $state<string | null>(null);

  const length = $derived(reason.length);
  const valid = $derived(length >= MIN && length <= MAX && reason.trim().length > 0);

  function ask() {
    reasonError = valid ? null : m.conn_reonboard_reason_invalid({ min: MIN, max: MAX });
    if (!valid) return;
    problem = null;
    failure = null;
    open = true;
  }

  async function confirm() {
    problem = null;
    failure = null;
    try {
      const next = await reonboardBaseline(
        browserClient(workspace(connection.workspace_id)),
        connection.id,
        reason
      );
      await storeConnection(queryClient, next);
      reason = "";
      toast.success(m.conn_reonboard_done());
    } catch (error) {
      if (isApiError(error) && error.status === 409) {
        open = false;
        const fresh = await refetchConnection(queryClient, connection).catch(() => null);
        failure = fresh?.baseline_state.last_error ?? m.conn_reonboard_failed_no_reason();
        return;
      }
      if (isApiError(error) && error.status === 422) {
        open = false;
        reasonError = connectionErrorText(error, "reonboard");
        return;
      }
      reportConnectionError(error, "reonboard");
      problem = connectionErrorText(error, "reonboard");
      throw error;
    }
  }
</script>

<Section title={m.conn_reonboard_title()} description={m.conn_reonboard_lead()} tone="danger">
  <div class="flex flex-col gap-1.5" data-testid="reonboard-section">
    <Label for="{id}-reason">{m.conn_reonboard_reason()}</Label>
    <Textarea
      id="{id}-reason"
      bind:value={reason}
      maxlength={MAX}
      rows={3}
      aria-invalid={reasonError ? true : undefined}
      aria-describedby="{id}-count{reasonError ? ` ${id}-error` : ''}"
      data-testid="reonboard-reason"
    />
    <p id="{id}-count" class="text-xs text-text-secondary" aria-live="polite">
      {m.conn_reonboard_count({ count: length, min: MIN, max: MAX })}
    </p>
    {#if reasonError}
      <p
        id="{id}-error"
        role="alert"
        class="text-xs text-destructive"
        data-testid="reonboard-error"
      >
        {reasonError}
      </p>
    {/if}
    {#if failure}
      <div role="alert" class="flex flex-col gap-2 text-sm" data-testid="reonboard-failure">
        <p class="text-destructive">{m.conn_reonboard_failed()} {failure}</p>
        <div>
          <Button size="sm" variant="outline" onclick={ask}>{m.conn_reonboard_try_again()}</Button>
        </div>
      </div>
    {/if}
  </div>
  {#snippet footer()}
    <Button variant="destructive" onclick={ask} data-testid="reonboard-open"
      >{m.conn_reonboard_action()}</Button
    >
  {/snippet}
</Section>

<TypedConfirmDialog
  bind:open
  title={m.conn_reonboard_confirm_title()}
  target={connection.name}
  expected={connection.name}
  consequence={m.conn_reonboard_consequence()}
  confirmLabel={m.conn_reonboard_action()}
  cancellable={false}
  onConfirm={confirm}
>
  {#if problem}<p role="alert" class="text-sm text-destructive">{problem}</p>{/if}
</TypedConfirmDialog>
