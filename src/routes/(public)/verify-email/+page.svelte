<script lang="ts">
  import { onMount } from "svelte";
  import { enhance } from "$app/forms";
  import { superForm } from "sveltekit-superforms";
  import { defaults } from "sveltekit-superforms";
  import { Button } from "#lib/components/ui/button/index.ts";
  import AuthShell from "#lib/features/auth/AuthShell.svelte";
  import { dropTokenFromUrl } from "#lib/features/auth/token-url.ts";
  import FormNotice from "#lib/features/auth/FormNotice.svelte";
  import ResendButton from "#lib/features/auth/ResendButton.svelte";
  import TextField from "#lib/features/auth/TextField.svelte";
  import { outcomeText, type AuthOutcome } from "#lib/features/auth/outcome.ts";
  import { emailMessage, emailOnlySchema } from "#lib/features/auth/schemas.ts";
  import SiteMeta from "#lib/features/site/SiteMeta.svelte";
  import { pageTitle } from "#lib/features/shell/title.ts";
  import { m } from "#paraglide/messages.js";
  import { localizeHref } from "#paraglide/runtime.js";
  import type { PageProps } from "./$types";

  let { data, form: result }: PageProps = $props();

  onMount(dropTokenFromUrl);

  let pending = $state(false);
  const outcome = $derived((result as { outcome?: AuthOutcome } | null)?.outcome ?? null);
  const hasToken = $derived(Boolean(data.token) && outcome?.kind !== "invalid-link");

  // Without a link, an address to send a new one to. A client-side form: the action is `?/resend`.
  const { form, errors } = superForm(defaults(emailOnlySchema.server), {
    SPA: true,
    validators: emailOnlySchema.client,
  });
  const emailError = $derived($errors.email ? emailMessage($form.email) : null);
</script>

<SiteMeta title={pageTitle(m.auth_title_verify())} description={m.auth_desc()} />

{#if hasToken}
  <AuthShell title={m.auth_verify_title()} lead={m.auth_verify_lead()}>
    <form
      method="POST"
      action="?/verify"
      class="flex flex-col gap-5"
      use:enhance={({ cancel }) => {
        if (pending) {
          cancel();
          return;
        }
        pending = true;
        return async ({ update }) => {
          await update({ reset: false });
          pending = false;
        };
      }}
    >
      <input type="hidden" name="token" value={data.token} />
      {#if outcome}
        {@const text = outcomeText(outcome)}
        {#if outcome.kind === "already-verified"}
          <FormNotice tone="success">{m.auth_verify_already()}</FormNotice>
        {:else if text}
          <FormNotice tone="error">{text}</FormNotice>
        {/if}
      {/if}
      {#if outcome?.kind === "already-verified"}
        <Button href={localizeHref("/login")} size="lg" class="h-10 w-full"
          >{m.auth_login_submit()}</Button
        >
      {:else}
        <Button type="submit" size="lg" class="h-10 w-full" disabled={pending}>
          {pending
            ? m.auth_working()
            : outcome?.kind === "in-progress"
              ? m.auth_verify_retry()
              : m.auth_verify_submit()}
        </Button>
      {/if}
    </form>
  </AuthShell>
{:else}
  <AuthShell
    title={data.malformed || outcome?.kind === "invalid-link"
      ? m.auth_link_invalid_title()
      : m.auth_verify_missing_title()}
    lead={data.malformed || outcome?.kind === "invalid-link"
      ? m.auth_verify_invalid_body()
      : m.auth_verify_missing_lead()}
  >
    <div class="flex flex-col gap-5">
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
      {#if !emailMessage($form.email)}
        <ResendButton email={$form.email} action="?/resend" label={m.auth_verify_resend_submit()} />
      {/if}
    </div>
    {#snippet footer()}
      <a
        href={localizeHref("/login")}
        class="font-medium text-foreground underline-offset-4 hover:underline"
        >{m.auth_back_to_sign_in()}</a
      >
    {/snippet}
  </AuthShell>
{/if}
