<script lang="ts">
  import "./layout.css";
  import { ModeWatcher } from "mode-watcher";
  import { Toaster } from "svelte-sonner";
  import LocaleSwitcher from "#lib/components/LocaleSwitcher.svelte";
  import { m } from "#paraglide/messages.js";
  import { localizeHref } from "#paraglide/runtime.js";
  import type { LayoutProps } from "./$types";

  let { children }: LayoutProps = $props();
</script>

<ModeWatcher />
<Toaster />

<header class="flex items-center justify-between border-b px-4 py-3">
  <a href={localizeHref("/")} class="font-semibold">{m.app_name()}</a>
  <LocaleSwitcher />
</header>

<main class="mx-auto max-w-3xl px-4 py-10">
  {@render children()}
</main>
