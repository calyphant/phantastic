<script lang="ts">
  import { superForm } from "sveltekit-superforms";
  import { Button } from "#lib/components/ui/button/index.ts";
  import AuthShell from "#lib/features/auth/AuthShell.svelte";
  import FormNotice from "#lib/features/auth/FormNotice.svelte";
  import ResendButton from "#lib/features/auth/ResendButton.svelte";
  import TextField from "#lib/features/auth/TextField.svelte";
  import { outcomeText } from "#lib/features/auth/outcome.ts";
  import { emailMessage, forgotSchema } from "#lib/features/auth/schemas.ts";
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
      validators: forgotSchema.client,
      onSubmit: check.onSubmit,
      resetForm: false,
    })
  );
  const { form, errors, enhance, submitting, message } = superform;

  const emailError = $derived($errors.email ? emailMessage($form.email) : null);
  const sent = $derived($message?.kind === "sent");
  const problem = $derived($message && !sent ? outcomeText($message) : null);
</script>

<SiteMeta title={pageTitle(m.auth_title_forgot())} description={m.auth_desc()} />

<AuthShell
  title={sent ? m.auth_sent_title() : m.auth_forgot_title()}
  lead={sent ? undefined : m.auth_forgot_lead()}
>
  {#if sent}
    <div class="flex flex-col gap-5">
      <p class="text-[15px] text-text-secondary">{m.auth_forgot_sent_body()}</p>
      <ResendButton email={$form.email} action="?/request" label={m.auth_resend()} />
    </div>
  {:else}
    <form method="POST" action="?/send" use:enhance novalidate class="flex flex-col gap-5">
      {#if problem}<FormNotice tone="error">{problem}</FormNotice>{/if}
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
      <Button
        type="submit"
        size="lg"
        class="h-10 w-full"
        disabled={$submitting}
        onpointerdown={keepFocus}
      >
        {$submitting ? m.auth_working() : m.auth_forgot_submit()}
      </Button>
    </form>
  {/if}
  {#snippet footer()}
    <a
      href={localizeHref("/login")}
      class="font-medium text-foreground underline-offset-4 hover:underline"
      >{m.auth_back_to_sign_in()}</a
    >
  {/snippet}
</AuthShell>
