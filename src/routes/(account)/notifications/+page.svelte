<script lang="ts">
  import { createInfiniteQuery, createQuery, useQueryClient } from "@tanstack/svelte-query";
  import { onDestroy, onMount } from "svelte";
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

  let tab = $state<Tab>("all");
  let workspaceId = $state<string>("");
  let kind = $state<string>("");
  const id = $props.id();

  const filter = $derived({
    tab,
    workspaceId: workspaceId || null,
    kind: (kind || null) as NotificationKind | null,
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
  // The total of the first page's answer; the archive and pinned tabs count what they show.
  const total = $derived(
    tab === "all" || tab === "unread"
      ? (pages[0]?.total ?? null)
      : list.hasNextPage
        ? null
        : rows.length
  );
  let now = $state(Date.now());

  onMount(() => watchUnread(queryClient));
  onDestroy(() => rowActions.dispose());
  $effect(() => {
    void list.dataUpdatedAt;
    now = Date.now();
  });

  // The archive and pinned tabs read the unfiltered list and keep only their rows (D8), so a page
  // may hold none of them. A page that added nothing is followed by the next, until a row shows
  // or the list ends; the API pages it, so each step is one bounded request.
  $effect(() => {
    if (tab !== "archive" || !list.hasNextPage || list.isFetching) return;
    const last = pages.at(-1);
    if (last && rowsFor(tab, last.items).length === 0) void list.fetchNextPage();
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
        onclick={() => (tab = item.value)}
        onkeydown={(event) => {
          const index = TABS.findIndex((t) => t.value === tab);
          const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
          if (!step) return;
          event.preventDefault();
          tab = TABS[(index + step + TABS.length) % TABS.length]!.value;
          document.getElementById(`${id}-tab-${tab}`)?.focus();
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
        bind:value={workspaceId}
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
        bind:value={kind}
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
  {#if list.status === "pending" || (rows.length === 0 && list.isFetchingNextPage)}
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
  title={m.notif_empty_archive_title()}
  target={m.notif_tab_archive()}
  consequence={m.notif_empty_archive_body()}
  confirmLabel={m.notif_empty_archive_action()}
  onConfirm={() => rowActions.emptyArchive()}
/>
