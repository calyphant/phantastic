<script lang="ts">
  import { onMount, untrack } from "svelte";
  import { goto } from "$app/navigation";
  import { isApiError, newIdempotencyKey, openShareLink } from "#lib/api/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import AuthShell from "#lib/features/auth/AuthShell.svelte";
  import { pageTitle } from "#lib/features/shell/title.ts";
  import { m } from "#paraglide/messages.js";
  import { localizeHref } from "#paraglide/runtime.js";
  import type { PageProps } from "./$types";

  // Open a shared workspace on a press (task 32, D7). The token moves from the address bar into
  // this component's state at once (a shallow replace to `/share`), so it is not left in the
  // history, a bookmark or a screenshot. One attempt keeps one Idempotency-Key: a retry after a
  // lost answer does not spend a second use of the link.

  let { data }: PageProps = $props();

  // The token is read once; it never goes back into a URL, a log or the cache.
  const token = untrack(() => data.token);
  const idempotencyKey = newIdempotencyKey();
  let busy = $state(false);
  let gone = $state(false);
  let problem = $state<string | null>(null);

  onMount(() => {
    // eslint-disable-next-line svelte/no-navigation-without-resolve -- localised
    void goto(localizeHref("/share"), { state: {}, shallow: true, replace: true });
  });

  async function open() {
    if (busy || gone) return;
    busy = true;
    problem = null;
    try {
      const access = await openShareLink(token, idempotencyKey);
      // eslint-disable-next-line svelte/no-navigation-without-resolve -- an id the server returned
      await goto(localizeHref(`/w/${encodeURIComponent(access.workspaceId)}`), {
        replace: true,
        refreshAll: true,
      });
    } catch (error) {
      if (isApiError(error) && error.status === 404) gone = true;
      else problem = m.share_failed();
    } finally {
      busy = false;
    }
  }
</script>

<!-- A plain title only: the shared meta tags would copy the token-bearing URL into the page. -->
<svelte:head>
  <title>{pageTitle(m.share_title())}</title>
  <meta name="referrer" content="no-referrer" />
</svelte:head>

<AuthShell title={m.share_title()} lead={m.share_lead()}>
  <div class="flex flex-col gap-4">
    {#if gone}
      <p role="alert" class="text-sm" data-testid="share-gone">{m.share_gone()}</p>
    {:else}
      {#if data.signedIn}
        <p class="text-sm text-text-secondary">{m.share_signed_in()}</p>
      {/if}
      {#if problem}
        <p role="alert" class="text-sm text-destructive">{problem}</p>
      {/if}
      <Button onclick={open} disabled={busy} aria-busy={busy}>
        {busy ? m.share_opening() : problem ? m.state_retry() : m.share_open()}
      </Button>
    {/if}
  </div>
</AuthShell>
