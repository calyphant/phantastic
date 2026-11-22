<script lang="ts">
  import SiteFooter from "#lib/features/site/SiteFooter.svelte";
  import SiteHeader from "#lib/features/site/SiteHeader.svelte";
  import { m } from "#paraglide/messages.js";

  // The public site: the product told to people who have not signed in yet. It reads no session
  // (F1).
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
