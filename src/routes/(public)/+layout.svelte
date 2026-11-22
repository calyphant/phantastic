<script lang="ts">
  import LocaleSwitcher from "#lib/components/LocaleSwitcher.svelte";
  import { m } from "#paraglide/messages.js";
  import { localizeHref } from "#paraglide/runtime.js";

  // Pages that need no session (sign-in, invites, share links, recovery emails): the name and the
  // language, and nothing that reads a session (F1).
  let { children } = $props();
</script>

<header class="flex items-center justify-between border-b px-4 py-3">
  <a href={localizeHref("/")} class="font-semibold">{m.app_name()}</a>
  <LocaleSwitcher />
</header>

<main class="mx-auto max-w-3xl px-4 py-10">
  {@render children()}
</main>
