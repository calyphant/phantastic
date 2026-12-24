<script lang="ts">
  import { createQuery } from "@tanstack/svelte-query";
  import type { AuditPage, WorkspaceMemberItem } from "#lib/api/index.ts";
  import AsyncView from "#lib/components/async-view/AsyncView.svelte";
  import { formatRelative } from "#lib/domain/format/time.ts";
  import type { Seed } from "#lib/features/account/queries.ts";
  import { pageExists, pathOf } from "#lib/features/shell/routes.ts";
  import { m } from "#paraglide/messages.js";
  import { getLocale } from "#paraglide/runtime.js";
  import ActorName from "../audit/ActorName.svelte";
  import { actorOf, renderEntry } from "../audit/entries.ts";
  import { membersQuery } from "../members/queries.ts";
  import { workspaceMessages } from "../messages.ts";
  import BoardCard from "./BoardCard.svelte";
  import { activityQuery } from "./queries.ts";

  // The five latest audit rows, through the audit page's renderer (task 19). Admins and owners.

  let {
    workspaceId,
    seed,
    membersSeed,
  }: {
    workspaceId: string;
    seed?: Seed<AuditPage>;
    membersSeed?: Seed<WorkspaceMemberItem[]>;
  } = $props();

  const activity = createQuery(() => activityQuery(workspaceId, true, seed));
  const members = createQuery(() => membersQuery(workspaceId, membersSeed));
  const href = $derived(
    pageExists("/w/[workspaceId]/audit") ? pathOf("/w/[workspaceId]/audit", { workspaceId }) : null
  );
  const now = Date.now();
</script>

<BoardCard
  title={m.board_activity_title()}
  {href}
  linkLabel={m.board_activity_all()}
  testid="card-activity"
>
  <AsyncView
    query={activity}
    messages={workspaceMessages}
    isEmpty={(page) => page.entries.length === 0}
    emptyTitle={m.board_activity_none()}
  >
    {#snippet success(page)}
      <ul class="flex flex-col gap-2.5">
        {#each page.entries as entry (entry.id)}
          {@const rendered = renderEntry(entry, { workspaceId })}
          <li class="flex flex-col text-sm">
            <span class="truncate">
              <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- built by pathOf -->
              {#if rendered.href}<a class="underline-offset-4 hover:underline" href={rendered.href}
                  >{rendered.summary}</a
                >{:else}{rendered.summary}{/if}
            </span>
            <span class="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-text-secondary">
              <ActorName actor={actorOf(entry, members.data ?? [])} />
              <span>{formatRelative(entry.created_at, now, getLocale()) ?? entry.created_at}</span>
            </span>
          </li>
        {/each}
      </ul>
    {/snippet}
  </AsyncView>
</BoardCard>
