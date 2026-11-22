<script lang="ts">
  import "./layout.css";
  import { QueryClientProvider } from "@tanstack/svelte-query";
  import { ModeWatcher } from "mode-watcher";
  import { invalidateAll } from "$app/navigation";
  import { onMount } from "svelte";
  import { Toaster, toast } from "svelte-sonner";
  import { keepSessionFresh, onImpersonationEnded } from "#lib/api/index.ts";
  import LocaleSwitcher from "#lib/components/LocaleSwitcher.svelte";
  import { createQueryClient } from "#lib/features/query/client.ts";
  import { NOTICES } from "#lib/notices.ts";
  import { m } from "#paraglide/messages.js";
  import { localizeHref } from "#paraglide/runtime.js";
  import type { LayoutProps } from "./$types";

  let { data, children }: LayoutProps = $props();

  // One cache per page load: this script runs per request on the server, so nothing is shared
  // between people (C19).
  const queryClient = createQueryClient();

  // Browser only (C19); the returned teardown removes the listener.
  onMount(keepSessionFresh);

  // A staff member's view as another user ended mid-page: reload, so the server answers as them
  // and nothing on screen keeps showing the other user's data.
  onMount(() => onImpersonationEnded(() => void invalidateAll()));

  // A notice is a code set by the server before a redirect, shown once (task 63). The toaster
  // only exists in the browser, and effects do not run on the server.
  $effect(() => {
    if (data.notice) toast.warning(NOTICES[data.notice]());
  });
</script>

<ModeWatcher />
<Toaster />

<header class="flex items-center justify-between border-b px-4 py-3">
  <a href={localizeHref("/")} class="font-semibold">{m.app_name()}</a>
  <LocaleSwitcher />
</header>

<QueryClientProvider client={queryClient}>
  <main class="mx-auto max-w-3xl px-4 py-10">
    {@render children()}
  </main>
</QueryClientProvider>
