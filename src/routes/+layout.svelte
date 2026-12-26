<script lang="ts">
  import "./layout.css";
  import faviconDark from "#lib/assets/favicon-dark.ico";
  import faviconLight from "#lib/assets/favicon-light.ico";
  import favicon from "#lib/assets/favicon.svg";
  import { QueryClientProvider } from "@tanstack/svelte-query";
  import { ModeWatcher } from "mode-watcher";
  import { beforeNavigate, invalidateAll } from "$app/navigation";
  import { onMount } from "svelte";
  import { Toaster, toast } from "svelte-sonner";
  import {
    keepSessionFresh,
    onImpersonationEnded,
    onSessionEnded,
    onWorkspaceLeft,
  } from "#lib/api/index.ts";
  import { connectivity } from "#lib/features/connectivity/connectivity.svelte.ts";
  import { holdWhileOffline } from "#lib/features/connectivity/hold.ts";
  import OfflineOverlay from "#lib/features/connectivity/OfflineOverlay.svelte";
  import { createQueryClient } from "#lib/features/query/client.ts";
  import {
    clearAllQueryDrafts,
    clearWorkspaceQueryDrafts,
  } from "#lib/features/sql-editor/drafts.svelte.ts";
  import { NOTICES } from "#lib/notices.ts";
  import type { LayoutProps } from "./$types";

  let { data, children }: LayoutProps = $props();

  // One cache per page load: this script runs per request on the server, so nothing is shared
  // between people (C19).
  const queryClient = createQueryClient();

  // Browser only (C19); the returned teardown removes the listener.
  onMount(keepSessionFresh);

  // Drop persisted SQL drafts whenever the session ends or access to a workspace is revoked (C9, C30).
  onMount(() => onSessionEnded(clearAllQueryDrafts));
  onMount(() => onWorkspaceLeft(clearWorkspaceQueryDrafts));

  // Marks the page as interactive, so a test (or a script) knows the forms are wired up and not
  // about to be sent the old-fashioned way.
  onMount(() => {
    document.documentElement.dataset.hydrated = "";
  });

  // Offline, the whole site stops and then carries on where it was, with no reload: calls wait,
  // queries and mutations pause, and the page is covered (`OfflineOverlay`). Browser only.
  const monitor = connectivity();
  onMount(() => holdWhileOffline(monitor, queryClient));

  // A page change needs the server, so it waits for the connection too; the address bar and the
  // page then still agree. Leaving the site is the browser's business.
  beforeNavigate((navigation) => {
    if (!monitor.online && navigation.type !== "leave") navigation.cancel();
  });

  // A staff member's view as another user ended mid-page: reload, so the server answers as them
  // and nothing on screen keeps showing the other user's data.
  onMount(() => onImpersonationEnded(() => void invalidateAll()));

  // A notice is a code set by the server before a redirect, shown once (task 63). The toaster
  // only exists in the browser, and effects do not run on the server.
  $effect(() => {
    if (data.notice) toast.warning(NOTICES[data.notice]());
  });
</script>

<svelte:head>
  <!-- The mark as a vector for browsers that take one, and the per-theme icons for the rest. -->
  <link rel="icon" href={favicon} type="image/svg+xml" />
  <link rel="icon" href={faviconLight} sizes="any" media="(prefers-color-scheme: light)" />
  <link rel="icon" href={faviconDark} sizes="any" media="(prefers-color-scheme: dark)" />
</svelte:head>

<Toaster />

<OfflineOverlay {monitor} />

<!-- Each area brings its own frame: the public pages a bare one, signed-in areas the shell. -->
<QueryClientProvider client={queryClient}>
  {@render children()}
</QueryClientProvider>

<!-- Last, so its inline theme script lands in the head after each page's title, description
     and share tags. It still runs before the body paints, so there is no flash of the wrong
     theme; but a crawler reading the head in order meets the page's words first. -->
<ModeWatcher />
