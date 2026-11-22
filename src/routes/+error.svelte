<script lang="ts">
  import { page } from "$app/state";
  import { m } from "#paraglide/messages.js";
  import { localizeHref } from "#paraglide/runtime.js";
  import { pageTitle } from "#lib/features/shell/title.ts";

  // The root error page has no area frame around it, so it carries the name and a way home.
  const heading = $derived(page.status === 404 ? m.not_found_title() : String(page.status));
</script>

<svelte:head>
  <title>{pageTitle(heading)}</title>
</svelte:head>

<header class="border-b px-4 py-3">
  <a href={localizeHref("/")} class="font-semibold">{m.app_name()}</a>
</header>
<main class="mx-auto max-w-3xl px-4 py-10">
  <h1 class="text-2xl font-semibold">{heading}</h1>
  <p class="mt-2 text-muted-foreground">
    {page.status === 404 ? m.not_found_body() : page.error?.message}
  </p>
</main>
