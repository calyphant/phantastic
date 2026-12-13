<script lang="ts">
  import { page } from "$app/state";
  import { SvelteURLSearchParams } from "svelte/reactivity";
  import { activityTabs, type ActivityTab } from "#lib/domain/migrations/activity.ts";
  import Deliveries from "#lib/features/migrations/activity/Deliveries.svelte";
  import EventLog from "#lib/features/migrations/activity/EventLog.svelte";
  import { m } from "#paraglide/messages.js";
  import type { PageProps } from "./$types";

  // The Activity page (Phase 6 task 75, D30): Events and Deliveries, the open one in `?tab=`
  // so a link opens it. A viewer sees Events only; the Deliveries tab joins for owners and
  // admins, because the outbox holds write actions (C12).

  let { data }: PageProps = $props();

  const tabs = $derived(activityTabs(data.role));
  const tab = $derived<ActivityTab>(
    (tabs.find((item) => item === page.url.searchParams.get("tab")) ?? "events") as ActivityTab
  );
  const hrefOf = (id: ActivityTab) => {
    const query = new SvelteURLSearchParams();
    if (id !== "events") query.set("tab", id);
    const suffix = query.toString();
    return suffix ? `${page.url.pathname}?${suffix}` : page.url.pathname;
  };
  const tabLabel = (id: ActivityTab) =>
    id === "events" ? m.migrations_activity_tab_events() : m.migrations_activity_tab_deliveries();
</script>

<svelte:head><title>{m.migrations_tab_activity()}</title></svelte:head>

<h2 class="mb-3 text-lg font-semibold">{m.migrations_tab_activity()}</h2>

<nav
  aria-label={m.migrations_activity_tabs_label()}
  class="mb-4 overflow-x-auto border-b border-border"
  data-testid="activity-tabs"
>
  <ul class="flex gap-4 whitespace-nowrap">
    {#each tabs as item (item)}
      <li>
        <a
          href={hrefOf(item)}
          aria-current={tab === item ? "page" : undefined}
          class="inline-block border-b-2 border-transparent px-1 pb-2 text-sm text-text-secondary hover:text-foreground aria-[current=page]:border-primary aria-[current=page]:text-foreground"
          >{tabLabel(item)}</a
        >
      </li>
    {/each}
  </ul>
</nav>

{#if tab === "events"}
  <EventLog workspaceId={data.workspaceId} connectionId={data.connection.id} role={data.role} />
{:else}
  <Deliveries workspaceId={data.workspaceId} connectionId={data.connection.id} />
{/if}
