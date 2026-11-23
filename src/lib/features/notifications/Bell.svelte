<script lang="ts">
  import BellIcon from "@lucide/svelte/icons/bell";
  import { createInfiniteQuery, createQuery, useQueryClient } from "@tanstack/svelte-query";
  import { onDestroy, onMount } from "svelte";
  import { Button } from "#lib/components/ui/button/index.ts";
  import * as Popover from "#lib/components/ui/popover/index.ts";
  import { Skeleton } from "#lib/components/ui/skeleton/index.ts";
  import { accountMessages } from "#lib/features/account/messages.ts";
  import { errorText, presentError } from "#lib/features/errors/present.ts";
  import { pathOf } from "#lib/features/shell/routes.ts";
  import { m } from "#paraglide/messages.js";
  import { createNotificationActions } from "./actions.svelte.ts";
  import { watchUnread } from "./live.svelte.ts";
  import NotificationRow from "./NotificationRow.svelte";
  import { inboxQuery, rowsFor, unreadQuery } from "./queries.ts";

  // The bell in the header (account.md, "Notifications"): the unread count, and the latest ten
  // when it opens. It shares the inbox's All list in the cache, so an action in either shows in
  // both. The caller hides it for a guest (D13).

  let { canWrite }: { canWrite: boolean } = $props();

  const queryClient = useQueryClient();
  const actions = createNotificationActions(queryClient);
  let open = $state(false);
  let now = $state(Date.now());

  const unread = createQuery(() => unreadQuery());
  const latest = createInfiniteQuery(() => ({
    ...inboxQuery({ tab: "all", workspaceId: null, kind: null }),
    enabled: open,
  }));
  const rows = $derived(
    rowsFor("all", latest.data?.pages.flatMap((page) => page.items) ?? []).slice(0, 10)
  );

  const count = $derived(unread.data ?? 0);
  // A count that could not be read is unknown, never zero (C24, C43): the bell says so.
  const countUnknown = $derived(unread.status === "error" && unread.data === undefined);
  const badge = $derived(count > 99 ? "99+" : String(count));

  onMount(() => watchUnread(queryClient));
  onDestroy(() => actions.dispose());

  $effect(() => {
    if (open) now = Date.now();
  });
</script>

<Popover.Root bind:open>
  <Popover.Trigger>
    {#snippet child({ props })}
      <Button
        {...props}
        variant="ghost"
        size="icon"
        class="relative"
        aria-label={countUnknown
          ? m.notif_bell_unknown()
          : count > 0
            ? m.notif_bell_unread({ count: badge })
            : m.notif_bell()}
        data-testid="bell"
      >
        <BellIcon />
        {#if countUnknown}
          <span
            class="absolute -top-0.5 -right-0.5 min-w-4 rounded-full border bg-muted px-1 text-center text-[10px] leading-4 font-semibold text-foreground"
            aria-hidden="true"
            data-testid="bell-unknown">?</span
          >
        {:else if count > 0}
          <span
            class="absolute -top-0.5 -right-0.5 min-w-4 rounded-full bg-destructive px-1 text-center text-[10px] leading-4 font-semibold text-destructive-foreground"
            aria-hidden="true"
            data-testid="bell-badge">{badge}</span
          >
        {/if}
      </Button>
    {/snippet}
  </Popover.Trigger>
  <!-- A labelled dialog: it opens in a portal outside the page's landmarks. -->
  <Popover.Content
    align="end"
    role="dialog"
    aria-label={m.notif_title()}
    class="w-[min(24rem,calc(100vw-2rem))] gap-0 p-0"
  >
    <div class="flex items-center justify-between gap-2 border-b px-3 py-2">
      <h2 class="text-sm font-medium">{m.notif_title()}</h2>
      {#if canWrite && (count > 0 || countUnknown)}
        <Button
          variant="ghost"
          size="xs"
          disabled={actions.busy.has("all:read")}
          onclick={() => void actions.readAll()}
        >
          {m.notif_read_all()}
        </Button>
      {/if}
    </div>
    <div class="max-h-[min(28rem,60vh)] overflow-y-auto">
      {#if latest.status === "pending"}
        <div class="flex flex-col gap-3 p-3" aria-busy="true" aria-label={m.notif_loading()}>
          {#each [0, 1, 2] as index (index)}
            <Skeleton class="h-10 w-full" />
          {/each}
        </div>
      {:else if latest.status === "error"}
        <div role="alert" class="flex flex-col items-start gap-2 p-3 text-sm">
          <p>{errorText(presentError(latest.error, accountMessages, { operation: "read" }))}</p>
          <Button variant="outline" size="sm" onclick={() => void latest.refetch()}>
            {m.state_retry()}
          </Button>
        </div>
      {:else if rows.length === 0}
        <p class="p-6 text-center text-sm text-text-secondary">{m.notif_empty()}</p>
      {:else}
        <ul class="divide-y">
          {#each rows as row (row.id)}
            <NotificationRow
              {row}
              {actions}
              {canWrite}
              {now}
              compact
              onopen={() => (open = false)}
            />
          {/each}
        </ul>
      {/if}
    </div>
    <div class="border-t p-2">
      <Button
        href={pathOf("/(account)/notifications", {})}
        variant="ghost"
        size="sm"
        class="w-full"
        onclick={() => (open = false)}
      >
        {m.notif_view_all()}
      </Button>
    </div>
  </Popover.Content>
</Popover.Root>
