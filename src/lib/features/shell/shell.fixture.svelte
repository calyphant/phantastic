<script lang="ts">
  import { QueryClientProvider } from "@tanstack/svelte-query";
  import type { ConnectionResponse } from "#lib/api/index.ts";
  import { createQueryClient } from "#lib/features/query/client.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import AppShell from "./AppShell.svelte";
  import ExtraBanner from "./banner.fixture.svelte";
  import ConnectionBanners from "./ConnectionBanners.svelte";
  import ImpersonationBanner from "./ImpersonationBanner.svelte";
  import { type NavSection } from "./nav.ts";
  import PanelOpener from "./panel.fixture.svelte";

  // The shell as an area layout uses it, with fixed entries, so the specs need no pages.

  let {
    sections,
    connection,
    impersonating = false,
    dismissible = false,
  }: {
    sections: NavSection[];
    connection?: ConnectionResponse;
    impersonating?: boolean;
    dismissible?: boolean;
  } = $props();

  // The header's bell reads the unread count; the specs answer it through msw.
  const queryClient = createQueryClient();
</script>

<QueryClientProvider client={queryClient}>
  <AppShell
    {sections}
    crumbs={[{ label: "Acme", href: "/w/acme" }, { label: "Connections" }]}
    account={{ name: "Ada Lovelace", email: "ada@example.com", staff: false }}
  >
    {#snippet sidebarHeader()}
      <p class="px-2 font-semibold">Acme</p>
    {/snippet}
    {#snippet sources()}
      {#if impersonating}
        <ImpersonationBanner
          name="Grace"
          expiresAt={new Date(Date.now() + 600_000).toISOString()}
          serverNow={new Date().toISOString()}
        />
      {/if}
      {#if connection}
        <ConnectionBanners {connection} />
      {/if}
      {#if dismissible}
        <ExtraBanner />
      {/if}
    {/snippet}
    <h1 class="text-xl font-semibold">Connections</h1>
    <PanelOpener />
    <Button variant="outline">After</Button>
  </AppShell>
</QueryClientProvider>
