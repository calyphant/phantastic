<script lang="ts">
  import { onMount, type Snippet } from "svelte";
  import * as Sidebar from "#lib/components/ui/sidebar/index.ts";
  import * as Tooltip from "#lib/components/ui/tooltip/index.ts";
  import AppSidebar from "./AppSidebar.svelte";
  import BannerRegion from "./BannerRegion.svelte";
  import { setBanners } from "./banners.svelte.ts";
  import CommandPalette from "./CommandPalette.svelte";
  import Header, { type Crumb } from "./Header.svelte";
  import type { NavSection } from "./nav.ts";
  import { setPanelHost } from "./panel.svelte.ts";
  import SlidePanelHost from "./SlidePanelHost.svelte";

  // The frame of every signed-in area (F1): sidebar, header, banners, the page, and the docked
  // panel beside it. It provides the banner stack and the panel host to everything inside.

  let {
    sections,
    sidebarHeader,
    crumbs,
    switchers,
    account,
    sources,
    children,
  }: {
    sections: NavSection[];
    sidebarHeader?: Snippet;
    crumbs: Crumb[];
    switchers?: Snippet;
    account: { name: string; email: string; staff: boolean; self?: boolean } | null;
    /** Components that register banners from the area's own state. */
    sources?: Snippet;
    children: Snippet;
  } = $props();

  const banners = setBanners();
  const panels = setPanelHost();

  // The rail state belongs to this viewer and this browser, so it lives in localStorage, which
  // can refuse (private windows, blocked storage); the sidebar then simply starts expanded.
  const RAIL_KEY = "caly-sidebar";
  let open = $state(true);
  let paletteOpen = $state(false);
  onMount(() => {
    try {
      const stored = localStorage.getItem(RAIL_KEY);
      if (stored !== null) open = stored === "open";
    } catch {
      // Storage is unavailable; keep the default.
    }
  });
  function remember(value: boolean) {
    try {
      localStorage.setItem(RAIL_KEY, value ? "open" : "rail");
    } catch {
      // Not remembered this time; nothing else depends on it.
    }
  }
</script>

<Tooltip.Provider delayDuration={200}>
  <Sidebar.Provider bind:open onOpenChange={remember}>
    <AppSidebar {sections} header={sidebarHeader} />
    <Sidebar.Inset class="min-w-0">
      <Header {crumbs} {switchers} {account} onOpenCommand={() => (paletteOpen = true)} />
      <BannerRegion stack={banners} />
      <div class="flex min-h-0 flex-1">
        <!-- The inset is the page's one <main>; this is its content column. -->
        <div class="min-w-0 flex-1 px-4 py-6 md:px-6">
          {@render children()}
        </div>
        <SlidePanelHost host={panels} />
      </div>
    </Sidebar.Inset>
    <CommandPalette {sections} bind:open={paletteOpen} />
    {@render sources?.()}
  </Sidebar.Provider>
</Tooltip.Provider>
