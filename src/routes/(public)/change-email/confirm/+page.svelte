<script lang="ts">
  import { onMount } from "svelte";
  import { enhance } from "$app/forms";
  import { Button } from "#lib/components/ui/button/index.ts";
  import AuthShell from "#lib/features/auth/AuthShell.svelte";
  import { dropTokenFromUrl } from "#lib/features/auth/token-url.ts";
  import FormNotice from "#lib/features/auth/FormNotice.svelte";
  import { outcomeText, type AuthOutcome } from "#lib/features/auth/outcome.ts";
  import SiteMeta from "#lib/features/site/SiteMeta.svelte";
  import { pageTitle } from "#lib/features/shell/title.ts";
  import { m } from "#paraglide/messages.js";
  import { localizeHref } from "#paraglide/runtime.js";
  import type { PageProps } from "./$types";

  let { data, form }: PageProps = $props();

  onMount(dropTokenFromUrl);

  let pending = $state(false);
  const done = $derived(Boolean((form as { done?: boolean } | null)?.done));
  const outcome = $derived((form as { outcome?: AuthOutcome } | null)?.outcome ?? null);
  const invalid = $derived(!data.token || outcome?.kind === "invalid-link");
</script>

<SiteMeta title={pageTitle(m.auth_title_change())} description={m.auth_desc()} />

{#if done}
  <AuthShell title={m.auth_change_done_title()} lead={m.auth_change_done_body()}>
    <Button href={localizeHref("/login")} size="lg" class="h-10 w-full"
      >{m.auth_login_submit()}</Button
    >
  </AuthShell>
{:else if invalid}
  <AuthShell title={m.auth_link_invalid_title()} lead={m.auth_change_invalid_body()}>
    <Button href={localizeHref("/login")} variant="outline" size="lg" class="h-10 w-full"
      >{m.auth_back_to_sign_in()}</Button
    >
  </AuthShell>
{:else}
  <AuthShell title={m.auth_change_title()} lead={m.auth_change_lead()}>
    <form
      method="POST"
      action="?/confirm"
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
        {#if text}<FormNotice tone="error">{text}</FormNotice>{/if}
      {/if}
      <Button type="submit" size="lg" class="h-10 w-full" disabled={pending}>
        {pending ? m.auth_working() : m.auth_change_submit()}
      </Button>
    </form>
  </AuthShell>
{/if}
