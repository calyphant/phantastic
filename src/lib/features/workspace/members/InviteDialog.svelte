<script lang="ts">
  import UserPlusIcon from "@lucide/svelte/icons/user-plus";
  import { useQueryClient } from "@tanstack/svelte-query";
  import { onDestroy } from "svelte";
  import {
    browserClient,
    inviteMember,
    isApiError,
    workspace,
    zInviteRequest,
    type InviteCreatedResponse,
    type LimitsResponse,
    type WorkspaceRole,
  } from "#lib/api/index.ts";
  import CopySecret from "#lib/components/copy-secret/CopySecret.svelte";
  import { Button } from "#lib/components/ui/button/index.ts";
  import * as Dialog from "#lib/components/ui/dialog/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import { Label } from "#lib/components/ui/label/index.ts";
  import { rolesBelow } from "#lib/domain/access/actions.ts";
  import PlanLimitPrompt from "#lib/features/billing/limit/PlanLimitPrompt.svelte";
  import { createIntentMutation } from "#lib/features/query/intent-mutation.svelte.ts";
  import { m } from "#paraglide/messages.js";
  import { workspaceKeys } from "../keys.ts";
  import { isMemberLimit, workspaceErrorText } from "../messages.ts";
  import { createWait } from "../retry-after.svelte.ts";
  import RoleSelect from "./RoleSelect.svelte";

  // Invite a member (task 23, D9, D10). Roles come from `rolesBelow`: teams.md allows only a role
  // below the inviter's own. After a `201` the accept link is shown once with CopySecret; it is
  // held in this component only and never written to the cache or the URL.

  let {
    workspaceId,
    myRole,
    members,
    limits,
    canChangePlan,
  }: {
    workspaceId: string;
    myRole: WorkspaceRole;
    /** The roster's size, for the plan-limit prompt. */
    members: number | null;
    limits: LimitsResponse | null | undefined;
    canChangePlan: boolean;
  } = $props();

  const queryClient = useQueryClient();
  const id = $props.id();
  const roles = $derived(rolesBelow(myRole));
  let open = $state(false);
  let email = $state("");
  let role = $state<WorkspaceRole | undefined>("viewer");
  let emailError = $state<string | null>(null);
  let formError = $state<string | null>(null);
  let limited = $state(false);
  let created = $state<InviteCreatedResponse | null>(null);
  const wait = createWait();
  onDestroy(() => wait.dispose());

  const invite = createIntentMutation(
    (body: { email: string; role: WorkspaceRole }) =>
      inviteMember(browserClient(workspace(workspaceId)), workspaceId, body),
    {
      idempotent: false,
      onSuccess: () =>
        queryClient.invalidateQueries({ queryKey: workspaceKeys.invites(workspaceId) }),
    }
  );

  // A close asked for while the invite is in flight is refused (C25): closing would drop the
  // answer, and the one-time link with it. The note says why until the flight ends.
  let blocked = $state(false);
  const closeRefused = $derived(blocked && invite.pending);

  function setOpen(next: boolean) {
    if (!next && invite.pending) {
      blocked = true;
      return;
    }
    blocked = false;
    open = next;
  }

  $effect(() => {
    // Each opening starts clean, and closing drops the one-time link with everything else.
    if (open) return;
    email = "";
    role = "viewer";
    emailError = null;
    formError = null;
    limited = false;
    created = null;
    invite.reset();
  });

  const acceptUrl = (token: string) =>
    new URL(`/invite/${encodeURIComponent(token)}`, window.location.origin).href;

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    if (invite.pending || wait.waiting) return;
    formError = null;
    limited = false;
    const parsed = zInviteRequest.safeParse({ email: email.trim(), role });
    if (!parsed.success || !role || !roles.includes(role)) {
      emailError = parsed.success ? null : m.invite_email_invalid();
      return;
    }
    emailError = null;
    try {
      created = await invite.submit({ email: parsed.data.email, role });
    } catch (error) {
      if (isMemberLimit(error)) {
        limited = true;
        return;
      }
      if (isApiError(error) && (error.status === 429 || error.status === 503)) {
        wait.start(error.retryAfter);
      }
      // A 403 INSUFFICIENT_ROLE has already asked the layout to reload the role (onRoleRefused).
      formError = workspaceErrorText(error, {
        operation: "mutation",
        fields: ["email", "role"],
        route: "invite",
      });
    }
  }
</script>

{#if roles.length > 0}
  <Dialog.Root bind:open={() => open, setOpen}>
    <Dialog.Trigger>
      {#snippet child({ props })}
        <Button {...props}><UserPlusIcon aria-hidden="true" />{m.invite_open()}</Button>
      {/snippet}
    </Dialog.Trigger>
    <Dialog.Content class="sm:max-w-md">
      {#if created}
        <Dialog.Header>
          <Dialog.Title>{m.invite_sent_title()}</Dialog.Title>
          <Dialog.Description>{m.invite_sent_lead({ email: created.email })}</Dialog.Description>
        </Dialog.Header>
        <div data-testid="invite-link">
          <CopySecret value={acceptUrl(created.token)} label={m.invite_link_label()} />
        </div>
        <Dialog.Footer>
          <Button onclick={() => (open = false)}>{m.invite_done()}</Button>
        </Dialog.Footer>
      {:else}
        <Dialog.Header>
          <Dialog.Title>{m.invite_title()}</Dialog.Title>
          <Dialog.Description>{m.invite_lead()}</Dialog.Description>
        </Dialog.Header>
        <form id="{id}-form" class="flex flex-col gap-4" onsubmit={submit} novalidate>
          <div class="flex flex-col gap-2">
            <Label for="{id}-email">{m.invite_email()}</Label>
            <Input
              id="{id}-email"
              type="email"
              bind:value={email}
              maxlength={255}
              autocomplete="off"
              aria-invalid={emailError ? true : undefined}
              aria-describedby={emailError ? `${id}-email-error` : undefined}
            />
            {#if emailError}
              <p id="{id}-email-error" class="text-xs text-destructive">{emailError}</p>
            {/if}
          </div>
          <div class="flex flex-col gap-2">
            <Label for="{id}-role">{m.invite_role()}</Label>
            <RoleSelect id="{id}-role" bind:value={role} {roles} />
          </div>
          {#if limited}
            <PlanLimitPrompt
              limit="workspace_members"
              limits={limits?.limits}
              used={members}
              {workspaceId}
              {canChangePlan}
            />
          {/if}
          {#if formError}
            <p role="alert" class="text-sm text-destructive" data-testid="form-error">
              {formError}
              {#if wait.waiting}{m.invite_wait({ seconds: wait.seconds })}{/if}
            </p>
          {/if}
        </form>
        {#if closeRefused}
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
          <Button
            type="submit"
            form="{id}-form"
            disabled={invite.pending || wait.waiting}
            aria-busy={invite.pending}
          >
            {invite.pending ? m.invite_sending() : m.invite_send()}
          </Button>
        </Dialog.Footer>
      {/if}
    </Dialog.Content>
  </Dialog.Root>
{/if}
