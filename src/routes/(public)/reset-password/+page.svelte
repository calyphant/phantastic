<script lang="ts">
  import { onMount } from "svelte";
  import { superForm } from "sveltekit-superforms";
  import { Button } from "#lib/components/ui/button/index.ts";
  import AuthShell from "#lib/features/auth/AuthShell.svelte";
  import { dropTokenFromUrl } from "#lib/features/auth/token-url.ts";
  import FormNotice from "#lib/features/auth/FormNotice.svelte";
  import PasswordField from "#lib/features/auth/PasswordField.svelte";
  import { outcomeText } from "#lib/features/auth/outcome.ts";
  import { newPasswordMessage, resetSchema } from "#lib/features/auth/schemas.ts";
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
      validators: resetSchema.client,
      onSubmit: check.onSubmit,
      resetForm: false,
    })
  );
  const { form, errors, enhance, submitting, message } = superform;

  onMount(dropTokenFromUrl);

  const passwordError = $derived(
    $errors.new_password ? newPasswordMessage($form.new_password) : null
  );
  const confirmError = $derived($errors.confirm ? m.auth_err_confirm() : null);
  const done = $derived($message?.kind === "done");
  const invalid = $derived(!data.token || $message?.kind === "invalid-link");
  const problem = $derived($message && !done && !invalid ? outcomeText($message) : null);
</script>

<SiteMeta title={pageTitle(m.auth_title_reset())} description={m.auth_desc()} />

{#if done}
  <AuthShell title={m.auth_reset_done_title()} lead={m.auth_reset_done_body()}>
    <Button href={localizeHref("/login")} size="lg" class="h-10 w-full"
      >{m.auth_login_submit()}</Button
    >
  </AuthShell>
{:else if invalid}
  <AuthShell title={m.auth_link_invalid_title()} lead={m.auth_reset_invalid_body()}>
    <Button href={localizeHref("/forgot-password")} size="lg" class="h-10 w-full"
      >{m.auth_reset_request_new()}</Button
    >
  </AuthShell>
{:else}
  <AuthShell title={m.auth_reset_title()} lead={m.auth_reset_lead()}>
    <form method="POST" use:enhance novalidate class="flex flex-col gap-5">
      <input type="hidden" name="token" value={data.token} />
      {#if problem}<FormNotice tone="error">{problem}</FormNotice>{/if}
      <PasswordField
        bind:value={$form.new_password}
        name="new_password"
        label={m.auth_new_password()}
        mode="new"
        generator
        autocomplete="new-password"
        error={passwordError}
        onuse={(password) => ($form.confirm = password)}
      />
      <PasswordField
        bind:value={$form.confirm}
        name="confirm"
        label={m.auth_confirm_password()}
        mode="current"
        autocomplete="new-password"
        error={confirmError}
      />
      <Button
        type="submit"
        size="lg"
        class="h-10 w-full"
        disabled={$submitting}
        onpointerdown={keepFocus}
      >
        {$submitting ? m.auth_working() : m.auth_reset_submit()}
      </Button>
    </form>
  </AuthShell>
{/if}
