<script lang="ts">
  import { createQuery } from "@tanstack/svelte-query";
  import { superForm } from "sveltekit-superforms";
  import { goto } from "$app/navigation";
  import { ACCOUNT, browserClient, deleteMe, isApiError, signOut } from "#lib/api/index.ts";
  import ConfirmDialog from "#lib/components/confirm/ConfirmDialog.svelte";
  import PageHeader from "#lib/components/page/PageHeader.svelte";
  import Section from "#lib/components/page/Section.svelte";
  import TypedConfirmDialog from "#lib/components/typed-confirm/TypedConfirmDialog.svelte";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { can } from "#lib/domain/access/can.ts";
  import { accountMessages } from "#lib/features/account/messages.ts";
  import { emailChangeSchema, passwordSchema } from "#lib/features/account/schemas.ts";
  import FormNotice from "#lib/features/auth/FormNotice.svelte";
  import PasswordField from "#lib/features/auth/PasswordField.svelte";
  import TextField from "#lib/features/auth/TextField.svelte";
  import { outcomeText } from "#lib/features/auth/outcome.ts";
  import {
    currentPasswordMessage,
    emailMessage,
    newPasswordMessage,
  } from "#lib/features/auth/schemas.ts";
  import { errorText, presentError } from "#lib/features/errors/present.ts";
  import { pageExists, pathOf } from "#lib/features/shell/routes.ts";
  import { workspacesQuery } from "#lib/features/workspaces/queries.ts";
  import { m } from "#paraglide/messages.js";
  import { localizeHref } from "#paraglide/runtime.js";
  import type { PageProps } from "./$types";

  // Password, email, every session, and the account itself (account.md, "Security"). Each write
  // is refused while a staff member views as this person (D7), here and again on the server.

  let { data }: PageProps = $props();

  const access = $derived(
    can("account.security", { role: null, impersonating: !!data.impersonation })
  );
  const deleteAccess = $derived(
    can("account.delete", { role: null, impersonating: !!data.impersonation })
  );

  // svelte-ignore state_referenced_locally
  const password = superForm(data.password, {
    validators: passwordSchema.client,
    resetForm: true,
    invalidateAll: false,
  });
  const { form: pwForm, errors: pwErrors, submitting: pwBusy, message: pwMessage } = password;

  // svelte-ignore state_referenced_locally
  const email = superForm(data.email, {
    validators: emailChangeSchema.client,
    resetForm: false,
    invalidateAll: false,
  });
  const { form: emForm, errors: emErrors, submitting: emBusy, message: emMessage } = email;

  // svelte-ignore state_referenced_locally
  const logoutAll = superForm(data.logoutAll, { invalidateAll: false });
  const { submitting: outBusy, message: outMessage } = logoutAll;

  /** A server-set code on a field ("wrong", "same") reads as its own sentence. */
  const has = (list: string[] | undefined, code: string) => list?.includes(code) ?? false;

  const oldError = $derived(
    has($pwErrors.old_password, "wrong")
      ? m.account_err_wrong_password()
      : $pwErrors.old_password
        ? currentPasswordMessage($pwForm.old_password)
        : null
  );
  const newError = $derived(
    has($pwErrors.new_password, "same")
      ? m.account_err_same_password()
      : $pwErrors.new_password
        ? (newPasswordMessage($pwForm.new_password) ?? m.account_err_same_password())
        : null
  );
  const confirmError = $derived($pwErrors.confirm ? m.auth_err_confirm() : null);
  const pwDone = $derived($pwMessage?.kind === "done");
  const pwProblem = $derived($pwMessage && !pwDone ? outcomeText($pwMessage) : null);

  const emPasswordError = $derived(
    has($emErrors.current_password, "wrong")
      ? m.account_err_wrong_password()
      : $emErrors.current_password
        ? currentPasswordMessage($emForm.current_password)
        : null
  );
  const emEmailError = $derived($emErrors.new_email ? emailMessage($emForm.new_email) : null);
  const emSent = $derived($emMessage?.kind === "sent");
  const emProblem = $derived($emMessage && !emSent ? outcomeText($emMessage) : null);
  const outProblem = $derived($outMessage ? outcomeText($outMessage) : null);

  let logoutOpen = $state(false);
  let logoutForm = $state<HTMLFormElement | null>(null);

  // Deleting the account (users.md, DELETE /me). A 409 means the person is the sole owner of a
  // workspace; the answer names none, so the owned rows of the workspace list are shown.
  let deleteOpen = $state(false);
  let deleteProblem = $state<string | null>(null);
  let blocked = $state(false);
  const owned = createQuery(() => ({ ...workspacesQuery(), enabled: blocked }));
  const ownedNames = $derived(
    (owned.data ?? []).filter((w) => w.role === "owner").map((w) => w.name)
  );

  async function removeAccount(signal: AbortSignal) {
    deleteProblem = null;
    blocked = false;
    try {
      await deleteMe(browserClient(ACCOUNT));
    } catch (error) {
      if (signal.aborted) throw error;
      if (isApiError(error) && error.status === 409) blocked = true;
      else
        deleteProblem = errorText(presentError(error, accountMessages, { operation: "mutation" }));
      throw error;
    }
    // The account is gone; its session goes with it.
    await signOut();
    // eslint-disable-next-line svelte/no-navigation-without-resolve -- localizeHref resolves it
    await goto(localizeHref("/login"), { invalidateAll: true });
  }

  const workspaceHref = (id: string) =>
    pageExists("/w/[workspaceId]/settings")
      ? pathOf("/w/[workspaceId]/settings", { workspaceId: id })
      : null;
</script>

<div class="mx-auto flex max-w-2xl flex-col gap-6">
  <PageHeader title={m.security_title()} lead={m.security_lead()} />

  {#if !access.allowed}
    <FormNotice tone="error">{access.blocker.label}</FormNotice>
  {/if}

  <Section title={m.security_password_title()} description={m.security_password_lead()}>
    <form
      method="POST"
      action="?/password"
      use:password.enhance
      novalidate
      class="flex flex-col gap-4"
      data-testid="password-form"
    >
      {#if pwDone}<FormNotice tone="success">{m.security_password_done()}</FormNotice>{/if}
      {#if pwProblem}<FormNotice tone="error">{pwProblem}</FormNotice>{/if}
      <input
        type="text"
        name="username"
        autocomplete="username"
        value={data.user.email}
        hidden
        readonly
      />
      <PasswordField
        bind:value={$pwForm.old_password}
        name="old_password"
        label={m.security_current_password()}
        mode="current"
        autocomplete="current-password"
        error={oldError}
      />
      <PasswordField
        bind:value={$pwForm.new_password}
        name="new_password"
        label={m.security_new_password()}
        mode="new"
        email={data.user.email}
        generator
        autocomplete="new-password"
        error={newError}
        onuse={(value) => ($pwForm.confirm = value)}
      />
      <PasswordField
        bind:value={$pwForm.confirm}
        name="confirm"
        label={m.auth_confirm_password()}
        mode="current"
        autocomplete="new-password"
        error={confirmError}
      />
      <Button type="submit" class="self-start" disabled={!access.allowed || $pwBusy}>
        {$pwBusy ? m.account_saving() : m.security_password_submit()}
      </Button>
    </form>
  </Section>

  <Section
    title={m.security_email_title()}
    description={m.security_email_lead({ email: data.user.email })}
  >
    <form
      method="POST"
      action="?/email"
      use:email.enhance
      novalidate
      class="flex flex-col gap-4"
      data-testid="email-form"
    >
      {#if emSent}
        <FormNotice tone="success">{m.security_email_sent({ email: $emForm.new_email })}</FormNotice
        >
      {/if}
      {#if emProblem}<FormNotice tone="error">{emProblem}</FormNotice>{/if}
      <TextField
        bind:value={$emForm.new_email}
        name="new_email"
        label={m.security_new_email()}
        kind="email"
        autocomplete="email"
        maxlength={255}
        error={emEmailError}
      />
      <PasswordField
        bind:value={$emForm.current_password}
        name="current_password"
        label={m.security_current_password()}
        mode="current"
        autocomplete="current-password"
        error={emPasswordError}
      />
      <Button type="submit" class="self-start" disabled={!access.allowed || $emBusy}>
        {$emBusy ? m.account_saving() : m.security_email_submit()}
      </Button>
    </form>
  </Section>

  <Section title={m.security_sessions_title()} description={m.security_sessions_lead()}>
    {#if outProblem}<FormNotice tone="error">{outProblem}</FormNotice>{/if}
    <form
      bind:this={logoutForm}
      method="POST"
      action="?/logoutAll"
      use:logoutAll.enhance
      class="hidden"
    ></form>
    <Button
      variant="outline"
      disabled={!access.allowed || $outBusy}
      onclick={() => (logoutOpen = true)}
    >
      {m.security_sessions_submit()}
    </Button>
  </Section>

  <Section title={m.security_delete_title()} description={m.security_delete_lead()} tone="danger">
    <Button
      variant="destructive"
      disabled={!deleteAccess.allowed}
      onclick={() => (deleteOpen = true)}
    >
      {m.security_delete_submit()}
    </Button>
  </Section>
</div>

<ConfirmDialog
  bind:open={logoutOpen}
  title={m.security_sessions_confirm_title()}
  target={data.user.email}
  consequence={m.security_sessions_confirm_body()}
  confirmLabel={m.security_sessions_submit()}
  onConfirm={() => logoutForm?.requestSubmit()}
/>

<TypedConfirmDialog
  bind:open={deleteOpen}
  title={m.security_delete_confirm_title()}
  target={data.user.email}
  consequence={m.security_delete_confirm_body()}
  confirmLabel={m.security_delete_submit()}
  expected={data.user.email}
  confirmDisabled={!deleteAccess.allowed}
  onConfirm={removeAccount}
>
  {#if blocked}
    <div role="alert" class="flex flex-col gap-2 text-sm" data-testid="delete-blocked">
      <p>{m.security_delete_blocked()}</p>
      {#if ownedNames.length > 0}
        <ul class="list-disc pl-5">
          {#each (owned.data ?? []).filter((w) => w.role === "owner") as workspace (workspace.id)}
            {@const href = workspaceHref(workspace.id)}
            <li>
              {#if href}<a class="underline" {href}>{workspace.name}</a>{:else}{workspace.name}{/if}
            </li>
          {/each}
        </ul>
      {/if}
    </div>
  {/if}
  {#if deleteProblem}<p role="alert" class="text-sm text-destructive">{deleteProblem}</p>{/if}
</TypedConfirmDialog>
