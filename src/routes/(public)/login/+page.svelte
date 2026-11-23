<script lang="ts">
  import { goto } from "$app/navigation";
  import { defaults, superForm } from "sveltekit-superforms";
  import { signIn } from "#lib/api/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import AuthShell from "#lib/features/auth/AuthShell.svelte";
  import FormNotice from "#lib/features/auth/FormNotice.svelte";
  import PasswordField from "#lib/features/auth/PasswordField.svelte";
  import ResendButton from "#lib/features/auth/ResendButton.svelte";
  import TextField from "#lib/features/auth/TextField.svelte";
  import { outcomeOf, outcomeText, type AuthOutcome } from "#lib/features/auth/outcome.ts";
  import { currentPasswordMessage, emailMessage, loginSchema } from "#lib/features/auth/schemas.ts";
  import SiteMeta from "#lib/features/site/SiteMeta.svelte";
  import { pageTitle } from "#lib/features/shell/title.ts";
  import { m } from "#paraglide/messages.js";
  import { localizeHref } from "#paraglide/runtime.js";
  import type { PageProps } from "./$types";

  let { data, form: sent }: PageProps = $props();

  // A form sent before the script loaded comes back here from the `login` action with its outcome.
  // svelte-ignore state_referenced_locally
  let outcome = $state<AuthOutcome | null>(sent?.outcome ?? null);
  // svelte-ignore state_referenced_locally
  const initial = { ...defaults(loginSchema.server).data, email: sent?.email ?? "" };

  // One flight at a time, and one message for every credential failure (C11).
  const { form, errors, enhance, submitting } = superForm(defaults(initial, loginSchema.server), {
    SPA: true,
    validators: loginSchema.client,
    resetForm: false,
    async onUpdate({ form: result }) {
      if (!result.valid) return;
      outcome = null;
      try {
        await signIn(result.data);
      } catch (error) {
        outcome = outcomeOf(error);
        // A wrong password is not kept on screen. Superforms writes the result's data back after
        // this handler, so it is cleared there as well.
        result.data.password = "";
        $form.password = "";
        return;
      }
      // With no `next`, this page's own load sends the signed-in person where sign-in lands: the
      // last-used workspace when it is still theirs, else `/workspaces` (D5).
      // eslint-disable-next-line svelte/no-navigation-without-resolve -- `next` is validated, and the default is localised
      await goto(data.next ?? localizeHref("/login"), { refreshAll: true, replace: true });
    },
  });

  // Sent before the script loads, the form must keep `next`; `?/login` alone would drop it.
  const loginAction = $derived(
    data.next ? `?/login&next=${encodeURIComponent(data.next)}` : "?/login"
  );

  const emailError = $derived($errors.email ? emailMessage($form.email) : null);
  const passwordError = $derived($errors.password ? currentPasswordMessage($form.password) : null);
  const text = $derived(outcome ? outcomeText(outcome) : null);
</script>

<SiteMeta title={pageTitle(m.auth_title_login())} description={m.auth_desc()} />

<AuthShell title={m.auth_login_title()} lead={m.auth_login_lead()}>
  <form method="POST" action={loginAction} use:enhance novalidate class="flex flex-col gap-5">
    {#if outcome?.kind === "pending-verification"}
      <FormNotice tone="error">
        <p class="font-medium">{m.auth_login_verify_title()}</p>
        <p class="mt-1 text-text-secondary">{m.auth_login_verify_body()}</p>
        <div class="mt-3">
          <ResendButton email={$form.email} action="?/resend" label={m.auth_login_resend()} />
        </div>
      </FormNotice>
    {:else if text}
      <FormNotice tone="error">{text}</FormNotice>
    {/if}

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
    <div class="flex flex-col gap-2">
      <PasswordField
        bind:value={$form.password}
        name="password"
        label={m.auth_password()}
        mode="current"
        autocomplete="current-password"
        error={passwordError}
      />
      <a
        href={localizeHref("/forgot-password")}
        class="w-fit text-[13px] text-text-secondary underline-offset-4 hover:text-foreground hover:underline"
        >{m.auth_login_forgot()}</a
      >
    </div>
    <Button type="submit" size="lg" class="h-10 w-full" disabled={$submitting}>
      {$submitting ? m.auth_working() : m.auth_login_submit()}
    </Button>
  </form>

  {#snippet footer()}
    {m.auth_login_no_account()}
    <a
      href={localizeHref("/register")}
      class="font-medium text-foreground underline-offset-4 hover:underline"
      >{m.auth_login_create()}</a
    >
  {/snippet}
</AuthShell>
