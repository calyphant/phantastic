<script lang="ts">
  import "./layout.css";
  import { QueryClientProvider } from "@tanstack/svelte-query";
  import { ModeWatcher } from "mode-watcher";
  import { invalidateAll } from "$app/navigation";
  import { onMount } from "svelte";
  import { Toaster, toast } from "svelte-sonner";
  import { keepSessionFresh, onImpersonationEnded } from "#lib/api/index.ts";
  import { createQueryClient } from "#lib/features/query/client.ts";
  import { NOTICES } from "#lib/notices.ts";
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

<!-- Each area brings its own frame: the public pages a bare one, signed-in areas the shell. -->
<QueryClientProvider client={queryClient}>
  {@render children()}
</QueryClientProvider>
