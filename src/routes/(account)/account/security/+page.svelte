<script lang="ts">
  import { createQuery } from "@tanstack/svelte-query";
  import { superForm } from "sveltekit-superforms";
  import { tick } from "svelte";
  import { get } from "svelte/store";
  import { goto } from "$app/navigation";
  import { ACCOUNT, browserClient, deleteMe, isApiError, signOut } from "#lib/api/index.ts";
  import ConfirmDialog from "#lib/components/confirm/ConfirmDialog.svelte";
  import PageHeader from "#lib/components/page/PageHeader.svelte";
  import Section from "#lib/components/page/Section.svelte";
  import TypedConfirmDialog from "#lib/components/typed-confirm/TypedConfirmDialog.svelte";
  import { Button, buttonVariants } from "#lib/components/ui/button/index.ts";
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
  import { checkBeforeSend } from "#lib/features/forms/check-before-send.ts";
  import { keepFocus } from "#lib/features/forms/keep-focus.ts";
  import { clearAllQueryDrafts } from "#lib/features/sql-editor/drafts.svelte.ts";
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

  // The password and email forms start closed behind a button, so the page reads as four short
  // groups. Each is a native <details>: it opens without JavaScript too, and the server-rendered
  // page after a refused no-JS submit comes back open because the form has errors.
  let pwOpener = $state<HTMLElement | null>(null);
  let emOpener = $state<HTMLElement | null>(null);

  const passwordCheck = checkBeforeSend();
  const password = passwordCheck.attach(
    // svelte-ignore state_referenced_locally
    superForm(data.password, {
      validators: passwordSchema.client,
      onSubmit: passwordCheck.onSubmit,
      resetForm: true,
      invalidateAll: false,
      onUpdated: ({ form }) => {
        if (form.message?.kind === "done") pwOpen = false;
      },
    })
  );
  const { form: pwForm, errors: pwErrors, submitting: pwBusy, message: pwMessage } = password;

  const emailCheck = checkBeforeSend();
  const email = emailCheck.attach(
    // svelte-ignore state_referenced_locally
    superForm(data.email, {
      validators: emailChangeSchema.client,
      onSubmit: emailCheck.onSubmit,
      resetForm: false,
      invalidateAll: false,
      onUpdated: ({ form }) => {
        if (form.message?.kind === "sent") emOpen = false;
      },
    })
  );
  const { form: emForm, errors: emErrors, submitting: emBusy, message: emMessage } = email;

  // svelte-ignore state_referenced_locally
  const logoutAll = superForm(data.logoutAll, {
    invalidateAll: false,
    onResult: ({ result }) => {
      // The action redirects only after revoking all sessions (or discovering a 401 session end).
      if (result.type === "redirect") clearAllQueryDrafts();
    },
  });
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

  /** Any field error the form holds. */
  const anyError = (errors: Record<string, unknown>) =>
    Object.values(errors).some((v) => (Array.isArray(v) ? v.length > 0 : Boolean(v)));
  // A form the server answered with something to fix (a no-JS submit renders the page again)
  // starts open. After that only the person opens and closes it: a check still running when
  // Cancel is pressed must not hold the form open.
  const answered = (message: { kind: string } | undefined, ok: string) =>
    message !== undefined && message.kind !== ok;
  let pwOpen = $state(anyError(get(pwErrors)) || answered(get(pwMessage), "done"));
  let emOpen = $state(anyError(get(emErrors)) || answered(get(emMessage), "sent"));

  /** Opening moves focus into the form; the opener is hidden while it is open. */
  async function opened(event: Event) {
    const details = event.currentTarget as HTMLDetailsElement;
    if (!details.open) return;
    await tick();
    details.querySelector<HTMLInputElement>("input:not([hidden])")?.focus();
  }

  /** Cancel drops the draft and its errors, closes, and gives focus back to the opener. */
  async function cancel(which: "password" | "email") {
    if (which === "password") {
      password.reset();
      pwOpen = false;
    } else {
      email.reset();
      emOpen = false;
    }
    await tick();
    (which === "password" ? pwOpener : emOpener)?.focus();
  }

  const opener = [
    buttonVariants({ variant: "outline" }),
    "w-fit cursor-pointer list-none group-open:hidden [&::-webkit-details-marker]:hidden",
  ];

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

  // A sent delete cannot be called back, so the dialog holds until it answers (cancellable=false).
  async function removeAccount() {
    deleteProblem = null;
    blocked = false;
    try {
      await deleteMe(browserClient(ACCOUNT));
    } catch (error) {
      if (isApiError(error) && error.status === 409) blocked = true;
      else
        deleteProblem = errorText(presentError(error, accountMessages, { operation: "mutation" }));
      throw error;
    }
    // The account is gone; its session and local SQL drafts go with it.
    await signOut();
    clearAllQueryDrafts();
    // eslint-disable-next-line svelte/no-navigation-without-resolve -- localizeHref resolves it
    await goto(localizeHref("/login"), { refreshAll: true });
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
    {#if pwDone && !pwOpen}
      <FormNotice tone="success">{m.security_password_done()}</FormNotice>
    {/if}
    <details
      class="group"
      bind:open={pwOpen}
      ontoggle={(event) => void opened(event)}
      data-testid="password-details"
    >
      <summary bind:this={pwOpener} class={opener}>{m.security_password_submit()}</summary>
      <form
        method="POST"
        action="?/password"
        use:password.enhance
        novalidate
        class="flex flex-col gap-4"
        data-testid="password-form"
      >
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
        <div class="flex flex-wrap gap-2">
          <Button type="submit" disabled={!access.allowed || $pwBusy} onpointerdown={keepFocus}>
            {$pwBusy ? m.account_saving() : m.security_password_submit()}
          </Button>
          <Button
            type="button"
            variant="ghost"
            onpointerdown={keepFocus}
            onclick={() => void cancel("password")}
          >
            {m.confirm_cancel()}
          </Button>
        </div>
      </form>
    </details>
  </Section>

  <Section
    title={m.security_email_title()}
    description={m.security_email_lead({ email: data.user.email })}
  >
    {#if emSent && !emOpen}
      <FormNotice tone="success">{m.security_email_sent({ email: $emForm.new_email })}</FormNotice>
    {/if}
    <details
      class="group"
      bind:open={emOpen}
      ontoggle={(event) => void opened(event)}
      data-testid="email-details"
    >
      <summary bind:this={emOpener} class={opener}>{m.security_email_open()}</summary>
      <form
        method="POST"
        action="?/email"
        use:email.enhance
        novalidate
        class="flex flex-col gap-4"
        data-testid="email-form"
      >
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
        <div class="flex flex-wrap gap-2">
          <Button type="submit" disabled={!access.allowed || $emBusy} onpointerdown={keepFocus}>
            {$emBusy ? m.account_saving() : m.security_email_submit()}
          </Button>
          <Button
            type="button"
            variant="ghost"
            onpointerdown={keepFocus}
            onclick={() => void cancel("email")}
          >
            {m.confirm_cancel()}
          </Button>
        </div>
      </form>
    </details>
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
  cancellable={false}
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
