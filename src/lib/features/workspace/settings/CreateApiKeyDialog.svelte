<script lang="ts">
  import type { CalendarDate } from "@internationalized/date";
  import PlusIcon from "@lucide/svelte/icons/plus";
  import { useQueryClient } from "@tanstack/svelte-query";
  import {
    browserClient,
    createApiKey,
    workspace,
    zCreateApiKeyRequest,
    type ApiKeyCreatedResponse,
    type WorkspaceRole,
  } from "#lib/api/index.ts";
  import CopySecret from "#lib/components/copy-secret/CopySecret.svelte";
  import DatePicker from "#lib/components/date-picker/DatePicker.svelte";
  import { endOfDayIso, isTodayOrPast } from "#lib/components/date-picker/local-date.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import * as Dialog from "#lib/components/ui/dialog/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import { Label } from "#lib/components/ui/label/index.ts";
  import * as Select from "#lib/components/ui/select/index.ts";
  import { roleName } from "#lib/domain/access/can.ts";
  import { createIntentMutation } from "#lib/features/query/intent-mutation.svelte.ts";
  import { m } from "#paraglide/messages.js";
  import { workspaceKeys } from "../keys.ts";
  import { workspaceErrorText } from "../messages.ts";
  import { API_KEY_SCOPES, effectiveRole, type ApiKeyScope } from "./api-key-scope.ts";

  // Create an API key (task 43, D3). Every scope is offered: a scope is a ceiling, and the form
  // shows what each acts as for the viewer's own role. The `key` is shown once in CopySecret;
  // closing asks whether it was saved, then the list is read again (never patched from the 201).
  // A 403 INSUFFICIENT_ROLE here means "not a member": the layout has already been told.

  let { workspaceId, myRole }: { workspaceId: string; myRole: WorkspaceRole } = $props();

  const SCOPES = {
    read: m.keys_scope_read,
    write: m.keys_scope_write,
    admin: m.keys_scope_admin,
  } satisfies Record<ApiKeyScope, () => string>;

  const queryClient = useQueryClient();
  const id = $props.id();
  let open = $state(false);
  let name = $state("");
  let scope = $state<ApiKeyScope>("read");
  let expiry = $state<CalendarDate | undefined>(undefined);
  let errors = $state<{ name?: string; expiry?: string }>({});
  let formError = $state<string | null>(null);
  let created = $state<ApiKeyCreatedResponse | null>(null);
  let confirming = $state(false);
  // A close asked for while the key is being created is refused (C25): closing would drop the
  // only answer that carries the secret. The note says why until the flight ends.
  let blocked = $state(false);

  const create = createIntentMutation(
    (body: { name: string; scope: ApiKeyScope; expires_at: string | null }) =>
      createApiKey(browserClient(workspace(workspaceId)), { ...body, workspace_id: workspaceId }),
    { idempotent: false }
  );

  function reset() {
    name = "";
    scope = "read";
    expiry = undefined;
    errors = {};
    formError = null;
    created = null;
    confirming = false;
    create.reset();
  }

  /** The dialog may close only once a shown key is confirmed saved, and never mid-flight. */
  function onOpenChange(next: boolean) {
    if (!next && create.pending) {
      blocked = true;
      return;
    }
    blocked = false;
    if (!next && created && !confirming) {
      confirming = true;
      open = true;
      return;
    }
    open = next;
    if (!next) {
      if (created)
        void queryClient.invalidateQueries({ queryKey: workspaceKeys.apiKeys(workspaceId) });
      reset();
    }
  }

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    if (create.pending) return;
    formError = null;
    const next: typeof errors = {};
    if (expiry && isTodayOrPast(expiry)) next.expiry = m.wskeys_expiry_past();
    // The end of the chosen day in the viewer's zone (users.md). The date rules live in
    // `local-date.ts`: used only here, in a handler the server render drops, their import would
    // survive in the SSR bundle as a bare side-effect import.
    const expiresAt = expiry ? endOfDayIso(expiry) : null;
    const body = { name: name.trim(), scope, expires_at: expiresAt };
    if (!zCreateApiKeyRequest.safeParse(body).success && !next.expiry) {
      next.name = m.wskeys_name_invalid();
    }
    errors = next;
    if (next.name || next.expiry) return;
    try {
      created = await create.submit(body);
    } catch (error) {
      formError = workspaceErrorText(error, {
        operation: "mutation",
        fields: ["name", "expires_at"],
      });
    }
  }
</script>

<Dialog.Root bind:open={() => open, onOpenChange}>
  <Dialog.Trigger>
    {#snippet child({ props })}
      <Button {...props}><PlusIcon aria-hidden="true" />{m.wskeys_create()}</Button>
    {/snippet}
  </Dialog.Trigger>
  <Dialog.Content class="sm:max-w-lg">
    {#if created}
      <Dialog.Header>
        <Dialog.Title>{m.wskeys_created_title()}</Dialog.Title>
        <Dialog.Description>{m.wskeys_created_lead()}</Dialog.Description>
      </Dialog.Header>
      <div data-testid="created-key">
        <CopySecret value={created.key} label={m.wskeys_key_label()} />
      </div>
      {#if confirming}
        <p role="alert" class="text-sm">{m.wskeys_saved_question()}</p>
        <Dialog.Footer>
          <Button variant="ghost" onclick={() => (confirming = false)}
            >{m.wskeys_saved_back()}</Button
          >
          <Button onclick={() => onOpenChange(false)}>{m.wskeys_saved_yes()}</Button>
        </Dialog.Footer>
      {:else}
        <Dialog.Footer>
          <Button onclick={() => onOpenChange(false)}>{m.invite_done()}</Button>
        </Dialog.Footer>
      {/if}
    {:else}
      <Dialog.Header>
        <Dialog.Title>{m.wskeys_create_title()}</Dialog.Title>
        <Dialog.Description>{m.wskeys_lead()}</Dialog.Description>
      </Dialog.Header>
      <form id="{id}-form" class="flex flex-col gap-4" onsubmit={submit} novalidate>
        <div class="flex flex-col gap-2">
          <Label for="{id}-name">{m.wskeys_name()}</Label>
          <Input
            id="{id}-name"
            bind:value={name}
            maxlength={120}
            autocomplete="off"
            aria-invalid={errors.name ? true : undefined}
            aria-describedby={errors.name ? `${id}-name-error` : undefined}
          />
          {#if errors.name}<p id="{id}-name-error" class="text-xs text-destructive">
              {errors.name}
            </p>{/if}
        </div>
        <div class="flex flex-col gap-2">
          <Label for="{id}-scope">{m.wskeys_scope()}</Label>
          <Select.Root type="single" bind:value={scope}>
            <Select.Trigger id="{id}-scope" class="w-full">{SCOPES[scope]()}</Select.Trigger>
            <Select.Content>
              {#each API_KEY_SCOPES as option (option)}
                <Select.Item value={option} label={SCOPES[option]()}>{SCOPES[option]()}</Select.Item
                >
              {/each}
            </Select.Content>
          </Select.Root>
          <div class="rounded-md bg-surface-subtle p-3 text-xs" data-testid="scope-ceiling">
            <p>{m.wskeys_ceiling({ role: roleName(myRole) })}</p>
            <ul class="mt-1 list-disc pl-4">
              {#each API_KEY_SCOPES as option (option)}
                <li>
                  {m.wskeys_ceiling_row({
                    scope: SCOPES[option](),
                    role: roleName(effectiveRole(option, myRole)),
                  })}
                </li>
              {/each}
            </ul>
          </div>
        </div>
        <div class="flex flex-col gap-2">
          <DatePicker id="{id}-expiry" label={m.wskeys_expiry()} bind:value={expiry} />
          <p class={["text-xs", errors.expiry ? "text-destructive" : "text-text-secondary"]}>
            {errors.expiry ?? m.wskeys_expiry_hint()}
          </p>
        </div>
        {#if formError}<p role="alert" class="text-sm text-destructive">{formError}</p>{/if}
      </form>
      {#if blocked && create.pending}
        <p role="status" class="text-sm text-text-secondary" data-testid="dialog-busy">
          {m.dialog_busy()}
        </p>
      {/if}
      <Dialog.Footer>
        <Dialog.Close>
          {#snippet child({ props })}
            <Button variant="ghost" {...props}>{m.confirm_cancel()}</Button>
          {/snippet}
        </Dialog.Close>
        <Button type="submit" form="{id}-form" disabled={create.pending} aria-busy={create.pending}>
          {create.pending ? m.wskeys_creating() : m.wskeys_create()}
        </Button>
      </Dialog.Footer>
    {/if}
  </Dialog.Content>
</Dialog.Root>
