<script lang="ts">
  import SiteFooter from "#lib/features/site/SiteFooter.svelte";
  import SiteHeader from "#lib/features/site/SiteHeader.svelte";
  import { m } from "#paraglide/messages.js";

  // Pages that need no session (sign-in, invites, share links, recovery emails) wear the public
  // site's header and footer, so arriving from the home page to sign in is the same place (F1).
  // Nothing here reads a session.
  let { children } = $props();
</script>

<a
  href="#content"
  class="sr-only z-(--z-tooltip) rounded-md bg-surface px-3 py-2 text-sm font-medium shadow-md focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
>
  {m.site_skip()}
</a>

<SiteHeader />

<main id="content" tabindex="-1" class="outline-none">
  {@render children()}
</main>

<SiteFooter />
