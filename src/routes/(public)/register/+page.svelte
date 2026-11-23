<script lang="ts">
  import { superForm } from "sveltekit-superforms";
  import { Button } from "#lib/components/ui/button/index.ts";
  import AuthShell from "#lib/features/auth/AuthShell.svelte";
  import FormNotice from "#lib/features/auth/FormNotice.svelte";
  import PasswordField from "#lib/features/auth/PasswordField.svelte";
  import ResendButton from "#lib/features/auth/ResendButton.svelte";
  import TextField from "#lib/features/auth/TextField.svelte";
  import { outcomeText } from "#lib/features/auth/outcome.ts";
  import {
    emailMessage,
    nameMessage,
    newPasswordMessage,
    registerSchema,
  } from "#lib/features/auth/schemas.ts";
  import SiteMeta from "#lib/features/site/SiteMeta.svelte";
  import { pageTitle } from "#lib/features/shell/title.ts";
  import { checkBeforeSend } from "#lib/features/forms/check-before-send.ts";
  import { keepFocus } from "#lib/features/forms/keep-focus.ts";
  import { m } from "#paraglide/messages.js";
  import { localizeHref } from "#paraglide/runtime.js";
  import type { PageProps } from "./$types";

  let { data }: PageProps = $props();

  const check = checkBeforeSend();
  const superform = check.attach(
    // svelte-ignore state_referenced_locally
    superForm(data.form, {
      validators: registerSchema.client,
      onSubmit: check.onSubmit,
      resetForm: false,
    })
  );
  const { form, errors, enhance, submitting, message } = superform;

  const emailError = $derived($errors.email ? emailMessage($form.email) : null);
  const nameError = $derived($errors.full_name ? nameMessage($form.full_name) : null);
  const passwordError = $derived(
    $errors.password ? newPasswordMessage($form.password, $form.email) : null
  );
  const sent = $derived($message?.kind === "sent");
  const problem = $derived($message && !sent ? outcomeText($message) : null);
</script>

<SiteMeta title={pageTitle(m.auth_title_register())} description={m.auth_desc()} />

{#if sent}
  <AuthShell title={m.auth_sent_title()}>
    <div class="flex flex-col gap-5">
      <p class="text-[15px] text-text-secondary">{m.auth_sent_body({ email: $form.email })}</p>
      <ResendButton email={$form.email} action="?/resend" label={m.auth_resend()} />
    </div>
    {#snippet footer()}
      <a
        href={localizeHref("/login")}
        class="font-medium text-foreground underline-offset-4 hover:underline"
        >{m.auth_back_to_sign_in()}</a
      >
    {/snippet}
  </AuthShell>
{:else}
  <AuthShell title={m.auth_register_title()} lead={m.auth_register_lead()}>
    <form method="POST" action="?/register" use:enhance novalidate class="flex flex-col gap-5">
      {#if problem}<FormNotice tone="error">{problem}</FormNotice>{/if}
      <TextField
        bind:value={$form.full_name}
        name="full_name"
        label={m.auth_name()}
        kind="name"
        placeholder={m.auth_name_placeholder()}
        autocomplete="name"
        maxlength={120}
        error={nameError}
      />
      <TextField
        bind:value={$form.email}
        name="email"
        label={m.auth_email()}
        kind="email"
        placeholder={m.auth_email_placeholder()}
        autocomplete="email"
        maxlength={255}
        error={emailError}
      />
      <PasswordField
        bind:value={$form.password}
        name="password"
        label={m.auth_password()}
        mode="new"
        email={$form.email}
        generator
        autocomplete="new-password"
        error={passwordError}
      />
      <Button
        type="submit"
        size="lg"
        class="h-10 w-full"
        disabled={$submitting}
        onpointerdown={keepFocus}
      >
        {$submitting ? m.auth_working() : m.auth_register_submit()}
      </Button>
      <p class="text-center text-xs text-text-secondary">
        {m.auth_register_agree()}
        <a href={localizeHref("/terms")} class="underline underline-offset-4 hover:text-foreground"
          >{m.auth_terms()}</a
        >
        {m.auth_and()}
        <a
          href={localizeHref("/privacy")}
          class="underline underline-offset-4 hover:text-foreground">{m.auth_privacy()}</a
        >.
      </p>
    </form>
    {#snippet footer()}
      {m.auth_register_have_account()}
      <a
        href={localizeHref("/login")}
        class="font-medium text-foreground underline-offset-4 hover:underline"
        >{m.auth_login_submit()}</a
      >
    {/snippet}
  </AuthShell>
{/if}
