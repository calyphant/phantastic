<script lang="ts">
  import LocaleSwitcher from "#lib/components/LocaleSwitcher.svelte";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { pageExists, pathOf } from "#lib/features/shell/routes.ts";
  import { SIGN_IN, SIGN_UP } from "#lib/features/site/domains.ts";
  import ThemeToggle from "#lib/features/site/ThemeToggle.svelte";
  import { m } from "#paraglide/messages.js";
  import { localizeHref } from "#paraglide/runtime.js";

  // The public site: the product told to people who have not signed in yet. It reads no session
  // (F1). Sign in and sign up show only once their pages exist, so no link here can 404.
  let { children } = $props();

  const signIn = pageExists(SIGN_IN) ? pathOf(SIGN_IN, {}) : null;
  const signUp = pageExists(SIGN_UP) ? pathOf(SIGN_UP, {}) : null;
  const year = new Date().getFullYear();
</script>

<a
  href="#content"
  class="sr-only z-(--z-tooltip) rounded-md bg-surface px-3 py-2 text-sm font-medium shadow-md focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
>
  {m.site_skip()}
</a>

<header class="sticky top-0 z-(--z-sticky) border-b bg-background">
  <div class="mx-auto flex h-14 max-w-6xl items-center gap-6 px-4 sm:px-6">
    <a href={localizeHref("/")} class="flex items-center gap-2 font-semibold tracking-tight">
      <span
        class="grid size-6 place-items-center rounded-md bg-primary text-[11px] font-bold text-primary-foreground"
        aria-hidden="true">C</span
      >
      {m.app_name()}
    </a>
    <nav aria-label={m.site_nav_label()} class="hidden items-center gap-5 text-sm sm:flex">
      <a href="#product" class="text-text-secondary hover:text-foreground">{m.site_nav_product()}</a
      >
      <a href="#security" class="text-text-secondary hover:text-foreground"
        >{m.site_nav_security()}</a
      >
    </nav>
    <div class="ml-auto flex items-center gap-2">
      <ThemeToggle />
      <LocaleSwitcher />
      {#if signIn}
        <Button href={signIn} variant="ghost" size="sm">{m.site_sign_in()}</Button>
      {/if}
      {#if signUp}
        <Button href={signUp} size="sm">{m.site_get_started()}</Button>
      {/if}
    </div>
  </div>
</header>

<main id="content" tabindex="-1" class="outline-none">
  {@render children()}
</main>

<footer class="border-t">
  <div
    class="mx-auto flex max-w-6xl flex-col gap-2 px-4 py-8 text-sm text-muted-foreground sm:flex-row sm:items-center sm:justify-between sm:px-6"
  >
    <p>{m.site_footer_tagline()}</p>
    <p>{m.site_footer_rights({ year })}</p>
  </div>
</footer>
