<script lang="ts">
  import { enhance } from "$app/forms";
  import { Button, buttonVariants } from "#lib/components/ui/button/index.ts";
  import AuthShell from "#lib/features/auth/AuthShell.svelte";
  import { pageTitle } from "#lib/features/shell/title.ts";
  import { m } from "#paraglide/messages.js";
  import { localizeHref } from "#paraglide/runtime.js";
  import type { PageProps } from "./$types";

  // Join a workspace from an invitation (task 33, D8). Signed in, one press posts `join`.
  // Signed out, sign-in comes back here through `next`; registering cannot, because the account
  // must be verified first (possibly in another tab), so the page says to open the link again.

  let { data, form }: PageProps = $props();

  let busy = $state(false);
  const next = $derived(`/invite/${encodeURIComponent(data.token)}`);
  const signInHref = $derived(localizeHref(`/login?next=${encodeURIComponent(next)}`));
</script>

<!-- A plain title only: the shared meta tags would copy the token-bearing URL into the page. -->
<svelte:head>
  <title>{pageTitle(m.invite_page_title())}</title>
  <meta name="referrer" content="no-referrer" />
</svelte:head>

<AuthShell title={m.invite_page_title()} lead={m.invite_page_lead()}>
  <div class="flex flex-col gap-4">
    {#if form?.message}
      <p role="alert" class="text-sm text-destructive" data-testid="invite-error">{form.message}</p>
    {/if}
    {#if data.email}
      {#if !form?.final}
        <p class="text-sm text-text-secondary">
          {m.invite_page_signed_in_as({ email: data.email })}
        </p>
        <form
          method="POST"
          action="?/join"
          use:enhance={() => {
            busy = true;
            return async ({ update }) => {
              await update();
              busy = false;
            };
          }}
        >
          <Button type="submit" class="w-full" disabled={busy} aria-busy={busy}>
            {busy ? m.invite_page_joining() : m.invite_page_join()}
          </Button>
        </form>
      {/if}
    {:else}
      <p class="text-sm text-text-secondary">{m.invite_page_signed_out()}</p>
      <div class="flex flex-wrap gap-2">
        <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- localised -->
        <a class={buttonVariants()} href={signInHref}>{m.invite_page_sign_in()}</a>
        <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- localised -->
        <a class={buttonVariants({ variant: "outline" })} href={localizeHref("/register")}>
          {m.invite_page_register()}
        </a>
      </div>
      <p class="text-xs text-text-secondary">{m.invite_page_verify_note()}</p>
    {/if}
  </div>
</AuthShell>
