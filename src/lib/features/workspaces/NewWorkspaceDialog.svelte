<script lang="ts">
  import PlusIcon from "@lucide/svelte/icons/plus";
  import { createQuery, useQueryClient } from "@tanstack/svelte-query";
  import { toast } from "svelte-sonner";
  import {
    ACCOUNT,
    browserClient,
    createWorkspace,
    isApiError,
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

  let { access }: { access: Access } = $props();

  const queryClient = useQueryClient();
  let open = $state(false);
  let name = $state("");
  let nameError = $state<string | null>(null);
  let formError = $state<string | null>(null);
  let refused = $state(false);
  const id = $props.id();

  const slots = createQuery(() => slotsQuery(open));
  const noSlot = $derived(refused || slots.data?.workspace_slots_remaining === 0);
  const billingHref = $derived(
    pageExists("/(account)/account/billing") ? pathOf("/(account)/account/billing", {}) : null
  );

  const create = createIntentMutation(
    (body: { name: string }) => createWorkspace(browserClient(ACCOUNT), body),
    {
      idempotent: false,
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
    // Each opening starts clean: an earlier refusal or draft does not carry over.
    if (open) return;
    name = "";
    nameError = null;
    formError = null;
    refused = false;
    create.reset();
  });

  function check(value: string): string | null {
    if (value.length === 0) return m.workspaces_name_empty();
    if (value.length > 120) return m.workspaces_name_long();
    return null;
  }

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    const value = name.trim();
    nameError = check(value);
    if (nameError || noSlot || create.pending) return;
    formError = null;
    try {
      const created = await create.submit({ name: value });
      open = false;
      toast.success(m.workspaces_created({ name: created.name }));
    } catch (error) {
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
  <Dialog.Root bind:open>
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
          {#if formError}<p role="alert" class="text-sm text-destructive">{formError}</p>{/if}
        </form>
      {/if}

      <Dialog.Footer>
        <Dialog.Close>
          {#snippet child({ props })}
            <Button variant="ghost" {...props}>{m.confirm_cancel()}</Button>
          {/snippet}
        </Dialog.Close>
        {#if !noSlot && slots.status === "success"}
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
