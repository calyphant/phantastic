<script lang="ts">
  import LocaleSwitcher from "#lib/components/LocaleSwitcher.svelte";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { pageExists, pathOf } from "#lib/features/shell/routes.ts";
  import { m } from "#paraglide/messages.js";
  import { localizeHref } from "#paraglide/runtime.js";
  import { SIGN_IN, SIGN_UP } from "./domains.ts";
  import Logo from "./Logo.svelte";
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
    <nav
      aria-label={m.site_nav_label()}
      class="ml-auto hidden items-center gap-6 text-[13px] sm:flex"
    >
      <a href="{home}#structure" class="text-text-secondary transition-colors hover:text-foreground"
        >{m.site_nav_product()}</a
      >
      <a href="{home}#security" class="text-text-secondary transition-colors hover:text-foreground"
        >{m.site_nav_security()}</a
      >
    </nav>
    <span class="hidden h-4 w-px bg-border sm:block" aria-hidden="true"></span>
    <div class="ml-auto flex items-center gap-2 sm:ml-0">
      <ThemeToggle />
      <LocaleSwitcher />
      {#if signIn}
        <Button href={signIn} variant="ghost" size="sm">{m.site_sign_in()}</Button>
      {/if}
      {#if signUp}
        <Button href={signUp} size="sm" class="rounded-full px-3">{m.site_get_started()}</Button>
      {/if}
    </div>
  </div>
</header>
