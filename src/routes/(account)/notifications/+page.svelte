<script lang="ts">
  import { createInfiniteQuery, createQuery, useQueryClient } from "@tanstack/svelte-query";
  import { onDestroy, onMount } from "svelte";
  import { goto } from "$app/navigation";
  import { page } from "$app/state";
  import type { NotificationKind, NotificationResponse } from "#lib/api/index.ts";
  import ConfirmDialog from "#lib/components/confirm/ConfirmDialog.svelte";
  import PageHeader from "#lib/components/page/PageHeader.svelte";
  import EmptyState from "#lib/components/states/EmptyState.svelte";
  import ErrorState from "#lib/components/states/ErrorState.svelte";
  import Unknown from "#lib/components/states/Unknown.svelte";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { Label } from "#lib/components/ui/label/index.ts";
  import { Skeleton } from "#lib/components/ui/skeleton/index.ts";
  import { can } from "#lib/domain/access/can.ts";
  import { accountMessages } from "#lib/features/account/messages.ts";
  import { presentError } from "#lib/features/errors/present.ts";
  import { createNotificationActions } from "#lib/features/notifications/actions.svelte.ts";
  import type { Tab } from "#lib/features/notifications/keys.ts";
  import { KNOWN_KINDS, lookOf } from "#lib/features/notifications/kinds.ts";
  import { watchUnread } from "#lib/features/notifications/live.svelte.ts";
  import NotificationRow from "#lib/features/notifications/NotificationRow.svelte";
  import { inboxQuery, rowsFor } from "#lib/features/notifications/queries.ts";
  import { workspacesQuery } from "#lib/features/workspaces/queries.ts";
  import { m } from "#paraglide/messages.js";
  import type { PageProps } from "./$types";

  // The inbox (account.md, "Notifications"). Every read is in the browser: the list pages and
  // changes as the person acts, so the server renders the frame and the first page loads here.

  let { data }: PageProps = $props();

  const queryClient = useQueryClient();
  const rowActions = createNotificationActions(queryClient);
  const canWrite = $derived(
    can("notifications.write", { role: null, impersonating: !!data.impersonation }).allowed
  );

  const TABS: { value: Tab; label: () => string }[] = [
    { value: "all", label: m.notif_tab_all },
    { value: "unread", label: m.notif_tab_unread },
    { value: "pinned", label: m.notif_tab_pinned },
    { value: "archive", label: m.notif_tab_archive },
  ];
  const TAB_VALUES = new Set<string>(TABS.map((item) => item.value));
  const KIND_VALUES = new Set<string>(KNOWN_KINDS);
  const UUID_PARAM = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

  const tab = $derived.by<Tab>(() => {
    const raw = page.url.searchParams.get("tab") ?? "all";
    return (TAB_VALUES.has(raw) ? raw : "all") as Tab;
  });
  const workspaceId = $derived.by(() => {
    const raw = page.url.searchParams.get("workspace") ?? "";
    return UUID_PARAM.test(raw) ? raw.toLowerCase() : "";
  });
  const kind = $derived.by<NotificationKind | "">(() => {
    const raw = page.url.searchParams.get("kind") ?? "";
    return KIND_VALUES.has(raw) ? (raw as NotificationKind) : "";
  });
  const id = $props.id();

  function setParams(next: { tab?: Tab; workspace?: string; kind?: string }) {
    const url = new URL(page.url.href);
    if (next.tab !== undefined) {
      if (next.tab === "all") url.searchParams.delete("tab");
      else url.searchParams.set("tab", next.tab);
    }
    if (next.workspace !== undefined) {
      if (UUID_PARAM.test(next.workspace))
        url.searchParams.set("workspace", next.workspace.toLowerCase());
      else url.searchParams.delete("workspace");
    }
    if (next.kind !== undefined) {
      if (KIND_VALUES.has(next.kind)) url.searchParams.set("kind", next.kind);
      else url.searchParams.delete("kind");
    }
    // eslint-disable-next-line svelte/no-navigation-without-resolve -- same pathname with updated query
    void goto(`${url.pathname}${url.search}`, { replace: true, reset: false });
  }

  const filter = $derived({
    tab,
    workspaceId: workspaceId || null,
    kind: kind || null,
  });
  const list = createInfiniteQuery(() => inboxQuery(filter));
  const workspaces = createQuery(() => workspacesQuery());

  const pages = $derived(list.data?.pages ?? []);
  const rows = $derived(
    rowsFor(
      tab,
      pages.flatMap((page) => page.items)
    )
  );
  // The API counts with the tab's own filters, so every tab shows the first page's total.
  const total = $derived(pages[0]?.total ?? null);
  let now = $state(Date.now());

  onMount(() => watchUnread(queryClient));
  onDestroy(() => rowActions.dispose());
  $effect(() => {
    void list.dataUpdatedAt;
    now = Date.now();
  });

  let removing = $state<NotificationResponse | null>(null);
  let removeOpen = $state(false);
  let emptyOpen = $state(false);

  function askRemove(row: NotificationResponse) {
    removing = row;
    removeOpen = true;
  }

  const sorted = $derived(
    [...KNOWN_KINDS].sort((a, b) => lookOf(a).label().localeCompare(lookOf(b).label()))
  );
</script>

<PageHeader title={m.notif_title()} lead={m.notif_lead()}>
  {#snippet actions()}
    {#if canWrite && tab !== "archive"}
      <Button
        variant="outline"
        disabled={rowActions.busy.has("all:read")}
        onclick={() => void rowActions.readAll()}
      >
        {m.notif_read_all()}
      </Button>
    {/if}
    {#if canWrite && tab === "archive" && rows.length > 0}
      <Button variant="outline" onclick={() => (emptyOpen = true)}>
        {m.notif_empty_archive_action()}
      </Button>
    {/if}
  {/snippet}
</PageHeader>

<div class="mb-4 flex flex-wrap items-end justify-between gap-4">
  <div role="tablist" aria-label={m.notif_title()} class="inline-flex rounded-lg bg-muted p-1">
    {#each TABS as item (item.value)}
      <button
        type="button"
        role="tab"
        id="{id}-tab-{item.value}"
        aria-selected={tab === item.value}
        aria-controls="{id}-panel"
        tabindex={tab === item.value ? 0 : -1}
        class="rounded-md px-3 py-1 text-sm font-medium text-text-secondary transition aria-selected:bg-background aria-selected:text-foreground aria-selected:shadow-sm"
        onclick={() => setParams({ tab: item.value })}
        onkeydown={(event) => {
          const index = TABS.findIndex((t) => t.value === tab);
          const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
          if (!step) return;
          event.preventDefault();
          const next = TABS[(index + step + TABS.length) % TABS.length]!.value;
          setParams({ tab: next });
          document.getElementById(`${id}-tab-${next}`)?.focus();
        }}
      >
        {item.label()}
      </button>
    {/each}
  </div>
  <div class="flex flex-wrap items-end gap-3">
    <div class="flex flex-col gap-1">
      <Label for="{id}-ws" class="text-xs">{m.notif_filter_workspace()}</Label>
      <select
        id="{id}-ws"
        value={workspaceId}
        onchange={(event) => setParams({ workspace: event.currentTarget.value })}
        class="h-8 rounded-md border bg-background px-2 text-sm"
      >
        <option value="">{m.notif_filter_any()}</option>
        {#each workspaces.data ?? [] as workspace (workspace.id)}
          <option value={workspace.id}>{workspace.name}</option>
        {/each}
      </select>
    </div>
    <div class="flex flex-col gap-1">
      <Label for="{id}-kind" class="text-xs">{m.notif_filter_kind()}</Label>
      <select
        id="{id}-kind"
        value={kind}
        onchange={(event) => setParams({ kind: event.currentTarget.value })}
        class="h-8 rounded-md border bg-background px-2 text-sm"
      >
        <option value="">{m.notif_filter_any()}</option>
        {#each sorted as value (value)}
          <option {value}>{lookOf(value).label()}</option>
        {/each}
      </select>
    </div>
  </div>
</div>

<div id="{id}-panel" role="tabpanel" aria-labelledby="{id}-tab-{tab}">
  {#if list.status === "pending"}
    <div class="flex flex-col gap-2" aria-busy="true" aria-label={m.notif_loading()}>
      {#each [0, 1, 2, 3, 4] as index (index)}<Skeleton class="h-14 w-full" />{/each}
    </div>
  {:else if list.status === "error"}
    <ErrorState
      error={presentError(list.error, accountMessages, { operation: "read" })}
      onRetry={() => void list.refetch()}
    />
  {:else if rows.length === 0}
    <EmptyState title={tab === "archive" ? m.notif_empty_archive() : m.notif_empty_tab()} />
  {:else}
    <p class="mb-2 text-sm text-text-secondary" data-testid="notif-count">
      {#if total === null}{m.notif_title()}: <Unknown />{:else}{m.notif_count({
          count: total,
        })}{/if}
    </p>
    <ul class="divide-y overflow-hidden rounded-xl border bg-surface shadow-(--elevation-sm)">
      {#each rows as row (row.id)}
        <NotificationRow {row} actions={rowActions} {canWrite} {now} onremove={askRemove} />
      {/each}
    </ul>
    <div class="mt-4 flex justify-center">
      {#if list.hasNextPage}
        <Button
          variant="outline"
          disabled={list.isFetchingNextPage}
          onclick={() => void list.fetchNextPage()}
        >
          {list.isFetchingNextPage ? m.notif_loading_more() : m.notif_load_more()}
        </Button>
      {:else}
        <p class="text-sm text-text-secondary">{m.notif_end()}</p>
      {/if}
    </div>
  {/if}
</div>

<ConfirmDialog
  bind:open={removeOpen}
  cancellable={false}
  title={m.notif_delete_title()}
  target={removing?.title ?? ""}
  consequence={m.notif_delete_body()}
  confirmLabel={m.notif_delete()}
  onConfirm={async () => {
    if (removing) await rowActions.remove(removing);
  }}
/>

<ConfirmDialog
  bind:open={emptyOpen}
  cancellable={false}
  title={m.notif_empty_archive_title()}
  target={m.notif_tab_archive()}
  consequence={m.notif_empty_archive_body()}
  confirmLabel={m.notif_empty_archive_action()}
  onConfirm={() => rowActions.emptyArchive()}
/>
