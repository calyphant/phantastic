<script lang="ts">
  import { page } from "$app/state";
  import { pageExists, pathOf, type RouteId } from "#lib/features/shell/routes.ts";
  import { m } from "#paraglide/messages.js";

  // The Migrations section's tabs (Phase 6 task 20). A tab is listed only when its page exists in
  // this build, so Branches, Approvals, Governance and Activity appear in the change that adds each.
  // At 390 px the row scrolls sideways instead of wrapping.

  let {
    workspaceId,
    connectionId,
    pages,
  }: { workspaceId: string; connectionId: string; pages?: ReadonlySet<RouteId> } = $props();

  const BASE = "/w/[workspaceId]/c/[connectionId]/migrations";
  const TABS: { route: RouteId; label: () => string }[] = [
    { route: BASE, label: m.migrations_tab_timeline },
    { route: `${BASE}/branches`, label: m.migrations_tab_branches },
    { route: `${BASE}/approvals`, label: m.migrations_tab_approvals },
    { route: `${BASE}/governance`, label: m.migrations_tab_governance },
    { route: `${BASE}/activity`, label: m.migrations_tab_activity },
  ];

  const tabs = $derived(
    TABS.filter((tab) => pageExists(tab.route, pages)).map((tab) => ({
      ...tab,
      href: pathOf(tab.route, { workspaceId, connectionId }),
      // A migration's own page sits under the Timeline.
      current:
        page.route.id === tab.route ||
        (tab.route === BASE && (page.route.id?.startsWith(`${BASE}/[migrationId]`) ?? false)),
    }))
  );
</script>

{#if tabs.length > 1}
  <nav aria-label={m.migrations_tabs_label()} class="mb-4 overflow-x-auto border-b border-border">
    <ul class="flex gap-4 whitespace-nowrap">
      {#each tabs as tab (tab.route)}
        <li>
          <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- pathOf localises it -->
          <a
            href={tab.href}
            aria-current={tab.current ? "page" : undefined}
            class="-mb-px inline-block border-b-2 border-transparent px-1 pb-2 text-sm text-text-secondary hover:text-foreground aria-[current=page]:border-primary aria-[current=page]:text-foreground"
            >{tab.label()}</a
          >
        </li>
      {/each}
    </ul>
  </nav>
{/if}
