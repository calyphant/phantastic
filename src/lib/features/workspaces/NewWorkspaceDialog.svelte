<script lang="ts">
  import PlusIcon from "@lucide/svelte/icons/plus";
  import { createQuery, useQueryClient } from "@tanstack/svelte-query";
  import { untrack } from "svelte";
  import { toast } from "svelte-sonner";
  import {
    ACCOUNT,
    browserClient,
    createWorkspace,
    isApiError,
    newIdempotencyKey,
    type WorkspaceSummary,
  } from "#lib/api/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import * as Dialog from "#lib/components/ui/dialog/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import { Label } from "#lib/components/ui/label/index.ts";
  import { Skeleton } from "#lib/components/ui/skeleton/index.ts";
  import type { Access } from "#lib/domain/access/can.ts";
  import { accountMessages } from "#lib/features/account/messages.ts";
  import { errorText, presentError } from "#lib/features/errors/present.ts";
  import { createIntentMutation } from "#lib/features/query/intent-mutation.svelte.ts";
  import { pageExists, pathOf } from "#lib/features/shell/routes.ts";
  import { m } from "#paraglide/messages.js";
  import { workspacesKeys } from "./keys.ts";
  import { slotsQuery } from "./queries.ts";

  // A new workspace takes one of the person's workspace slots (teams.md, billing.md). The slots
  // are read when the dialog opens; with none left nothing is sent and the way to buy one is
  // offered. The server still decides: a 403 from a race with another tab says the same.
  // Each attempt carries an Idempotency-Key, so when its answer is lost (a dropped connection, a
  // 5xx) the person may try that same attempt again once without making a second workspace. That
  // attempt outlives closing the dialog: a fresh one would carry a new key and could make a
  // second workspace and spend a second slot (C14, C49). While a create is in flight the dialog
  // cannot close, because closing cannot call the request back (C25).

  let { access }: { access: Access } = $props();

  const queryClient = useQueryClient();
  let open = $state(false);
  let name = $state("");
  let nameError = $state<string | null>(null);
  let formError = $state<string | null>(null);
  let refused = $state(false);
  // The last attempt failed without an answer that says what happened.
  let unknown = $state(false);
  const id = $props.id();

  const getOpen = () => open;
  function setOpen(next: boolean) {
    if (!next && create.pending) return;
    open = next;
  }

  const slots = createQuery(() => slotsQuery(open));
  const noSlot = $derived(refused || slots.data?.workspace_slots_remaining === 0);
  const billingHref = $derived(
    pageExists("/(account)/account/billing") ? pathOf("/(account)/account/billing", {}) : null
  );

  const create = createIntentMutation(
    (body: { name: string }, intent) =>
      createWorkspace(browserClient(ACCOUNT), body, intent.idempotencyKey ?? newIdempotencyKey()),
    {
      idempotent: true,
      onSuccess: async (created) => {
        queryClient.setQueryData<WorkspaceSummary[]>(workspacesKeys.list(), (list) => [
          ...(list ?? []),
          { ...created, role: "owner", created_at: new Date().toISOString() },
        ]);
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: workspacesKeys.list() }),
          queryClient.invalidateQueries({ queryKey: workspacesKeys.slots() }),
        ]);
      },
    }
  );

  $effect(() => {
    // Each opening starts clean: an earlier refusal or draft does not carry over. An attempt whose
    // outcome is unknown is kept, name and key, so reopening offers that same attempt again.
    if (open) return;
    if (untrack(() => unknown)) {
      // The list is read again on the way out, so the person can see whether it was made.
      void queryClient.invalidateQueries({ queryKey: workspacesKeys.list() });
      return;
    }
    name = "";
    nameError = null;
    formError = null;
    refused = false;
    unknown = false;
    create.reset();
  });

  function check(value: string): string | null {
    if (value.length === 0) return m.workspaces_name_empty();
    if (value.length > 120) return m.workspaces_name_long();
    return null;
  }

  /** No answer, or a 5xx: the workspace may or may not exist. */
  const outcomeUnknown = (error: unknown) =>
    !isApiError(error) || error.status === 0 || error.status >= 500;

  function submit(event: SubmitEvent) {
    event.preventDefault();
    // Enter after a lost answer repeats that attempt, never a second create beside it.
    if (unknown && create.canRetry) {
      void settle(() => create.retry());
      return;
    }
    const value = name.trim();
    nameError = check(value);
    if (nameError || noSlot || create.pending) return;
    void settle(() => create.submit({ name: value }));
  }

  async function settle(send: () => Promise<{ name: string }>) {
    formError = null;
    unknown = false;
    try {
      const created = await send();
      open = false;
      toast.success(m.workspaces_created({ name: created.name }));
    } catch (error) {
      if (outcomeUnknown(error) && create.canRetry) {
        unknown = true;
        formError = m.workspaces_create_unknown();
        return;
      }
      if (outcomeUnknown(error)) {
        // The one retry was lost too. A new press would carry a new key, so the list is read
        // again and the person checks it before creating another.
        formError = m.workspaces_create_still_unknown();
        void queryClient.invalidateQueries({ queryKey: workspacesKeys.list() });
        return;
      }
      if (isApiError(error) && error.status === 403 && error.code === "ENTITLEMENT_EXCEEDED") {
        refused = true;
        void slots.refetch();
        return;
      }
      const presented = presentError(error, accountMessages, {
        operation: "mutation",
        fields: ["name"],
      });
      if (presented.kind === "fields" && presented.fields.name) {
        nameError = presented.fields.name.join(" ");
        formError = presented.form.join(" ") || null;
      } else {
        formError = errorText(presented);
      }
    }
  }
</script>

{#if access.allowed}
  <Dialog.Root bind:open={getOpen, setOpen}>
    <Dialog.Trigger>
      {#snippet child({ props })}
        <Button {...props}><PlusIcon aria-hidden="true" />{m.workspaces_new()}</Button>
      {/snippet}
    </Dialog.Trigger>
    <Dialog.Content class="sm:max-w-md">
      <Dialog.Header>
        <Dialog.Title>{m.workspaces_new_title()}</Dialog.Title>
        <Dialog.Description>{m.workspaces_new_lead()}</Dialog.Description>
      </Dialog.Header>

      {#if slots.status === "pending" && !refused}
        <div class="flex flex-col gap-2" aria-busy="true">
          <Skeleton class="h-4 w-40" />
          <Skeleton class="h-9 w-full" />
        </div>
      {:else if slots.status === "error" && !refused}
        <p role="alert" class="text-sm">
          {errorText(presentError(slots.error, accountMessages, { operation: "read" }))}
          <Button variant="link" size="sm" onclick={() => void slots.refetch()}>
            {m.state_retry()}
          </Button>
        </p>
      {:else if noSlot}
        <div role="alert" class="flex flex-col gap-3 text-sm" data-testid="no-slot">
          <p>{m.account_error_no_slot()}</p>
          {#if slots.data}
            <p class="text-text-secondary">
              {m.workspaces_slots_used({
                used: slots.data.active_owned_workspace_count,
                total: slots.data.workspace_slots_total,
              })}
            </p>
          {/if}
          {#if billingHref}
            <Button href={billingHref} variant="outline" class="self-start">
              {m.workspaces_buy_slot()}
            </Button>
          {/if}
        </div>
      {:else}
        <form id="{id}-form" class="flex flex-col gap-2" onsubmit={submit} novalidate>
          <Label for="{id}-name">{m.workspaces_name()}</Label>
          <Input
            id="{id}-name"
            name="name"
            bind:value={name}
            maxlength={120}
            autocomplete="off"
            readonly={unknown}
            aria-invalid={nameError ? true : undefined}
            aria-describedby={nameError ? `${id}-name-error` : `${id}-slots`}
          />
          {#if nameError}
            <p id="{id}-name-error" class="text-xs text-destructive" data-testid="name-error">
              {nameError}
            </p>
          {:else if slots.data}
            <p id="{id}-slots" class="text-xs text-text-secondary">
              {m.workspaces_slots_left({ count: slots.data.workspace_slots_remaining })}
            </p>
          {/if}
          {#if formError}
            <p role="alert" class="text-sm text-destructive" data-testid="form-error">
              {formError}
            </p>
          {/if}
        </form>
      {/if}

      {#if create.pending}
        <p role="status" class="text-sm text-text-secondary" data-testid="create-pending">
          {m.workspaces_creating_wait()}
        </p>
      {/if}
      <Dialog.Footer>
        <Dialog.Close>
          {#snippet child({ props })}
            <Button variant="ghost" {...props} disabled={create.pending}
              >{m.confirm_cancel()}</Button
            >
          {/snippet}
        </Dialog.Close>
        {#if !noSlot && slots.status === "success" && unknown && create.canRetry}
          <Button
            variant="outline"
            onclick={() => void settle(() => create.retry())}
            disabled={create.pending}
            aria-busy={create.pending}
          >
            {m.state_retry()}
          </Button>
        {:else if !noSlot && slots.status === "success"}
          <Button
            type="submit"
            form="{id}-form"
            disabled={create.pending}
            aria-busy={create.pending}
          >
            {create.pending ? m.workspaces_creating() : m.workspaces_create()}
          </Button>
        {/if}
      </Dialog.Footer>
    </Dialog.Content>
  </Dialog.Root>
{/if}
