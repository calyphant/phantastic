<script lang="ts">
  import { page } from "$app/state";
  import { pageExists, pathOf, type RouteId } from "#lib/features/shell/routes.ts";
  import { m } from "#paraglide/messages.js";

  // The Schema section's tabs (Phase 5 task 19). A tab is shown only when its page exists in this
  // build, so Types, Sequences and Compare appear in the change that adds each page.

  let {
    workspaceId,
    connectionId,
    schema,
    pages,
  }: {
    workspaceId: string;
    connectionId: string;
    schema: string;
    pages?: ReadonlySet<RouteId>;
  } = $props();

  const BASE = "/w/[workspaceId]/c/[connectionId]/schema/[schema]";
  const TABS: { route: RouteId; label: () => string }[] = [
    { route: BASE, label: m.schemas_tab_tables },
    { route: `${BASE}/types`, label: m.schemas_tab_types },
    { route: `${BASE}/sequences`, label: m.schemas_tab_sequences },
    { route: `${BASE}/compare`, label: m.schemas_tab_compare },
  ];

  const tabs = $derived(
    TABS.filter((tab) => pageExists(tab.route, pages)).map((tab) => ({
      ...tab,
      href: pathOf(tab.route, { workspaceId, connectionId, schema }),
      // The list's tab stays current on a table's page, which sits under it.
      current:
        page.route.id === tab.route ||
        (tab.route === BASE && (page.route.id?.startsWith(`${BASE}/tables`) ?? false)),
    }))
  );
</script>

{#if tabs.length > 1}
  <nav aria-label={m.schemas_tabs_label()} class="mb-4 border-b border-border">
    <ul class="flex gap-4">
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
