<script lang="ts">
  import LocaleSwitcher from "#lib/components/LocaleSwitcher.svelte";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { pageExists, pathOf } from "#lib/features/shell/routes.ts";
  import { m } from "#paraglide/messages.js";
  import { localizeHref } from "#paraglide/runtime.js";
  import { SIGN_IN, SIGN_UP } from "./domains.ts";
  import Logo from "./Logo.svelte";
  import MobileMenu from "./MobileMenu.svelte";
  import ProductMenu from "./ProductMenu.svelte";
  import ThemeToggle from "./ThemeToggle.svelte";

  // Sign in and sign up show only once their pages exist, so the header never links to a 404.
  const signIn = pageExists(SIGN_IN) ? pathOf(SIGN_IN, {}) : null;
  const signUp = pageExists(SIGN_UP) ? pathOf(SIGN_UP, {}) : null;
  const home = localizeHref("/");
</script>

<header class="sticky top-0 z-(--z-sticky) border-b bg-background">
  <div class="mx-auto flex h-16 max-w-6xl items-center gap-6 px-4 sm:px-6">
    <a href={home} class="flex items-center gap-2 text-[15px] font-semibold tracking-tight">
      <Logo class="h-[22px] w-5" />
      {m.app_name()}
    </a>
    <div class="ml-auto hidden sm:block">
      <ProductMenu />
    </div>
    <span class="hidden h-4 w-px bg-border sm:block" aria-hidden="true"></span>
    <div class="ml-auto flex items-center gap-2 sm:ml-0">
      <ThemeToggle />
      <LocaleSwitcher />
      {#if signIn}
        <Button href={signIn} variant="ghost" size="sm" class="hidden sm:inline-flex"
          >{m.site_sign_in()}</Button
        >
      {/if}
      {#if signUp}
        <Button href={signUp} size="sm" class="hidden rounded-full px-3 sm:inline-flex"
          >{m.site_get_started()}</Button
        >
      {/if}
      <div class="sm:hidden"><MobileMenu {signIn} {signUp} /></div>
    </div>
  </div>
</header>
