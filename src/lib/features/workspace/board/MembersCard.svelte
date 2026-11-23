<script lang="ts">
  import { createQuery } from "@tanstack/svelte-query";
  import type { PendingInviteItem, WorkspaceMemberItem } from "#lib/api/index.ts";
  import AsyncView from "#lib/components/async-view/AsyncView.svelte";
  import type { Seed } from "#lib/features/account/queries.ts";
  import { pageExists, pathOf } from "#lib/features/shell/routes.ts";
  import { roleLabel } from "#lib/features/workspaces/labels.ts";
  import { m } from "#paraglide/messages.js";
  import MemberAvatar from "../members/MemberAvatar.svelte";
  import { invitesQuery, membersQuery } from "../members/queries.ts";
  import { workspaceMessages } from "../messages.ts";
  import BoardCard from "./BoardCard.svelte";

  // Up to five members with their role, and the pending-invite count for admins (task 19).

  let {
    workspaceId,
    userId,
    showInvites,
    showLink,
    membersSeed,
    invitesSeed,
  }: {
    workspaceId: string;
    userId: string | null;
    /** `can("invites.manage")` allowed the viewer. */
    showInvites: boolean;
    /** The members page is for members; a share-link guest sees the card only. */
    showLink: boolean;
    membersSeed?: Seed<WorkspaceMemberItem[]>;
    invitesSeed?: Seed<PendingInviteItem[]>;
  } = $props();

  const members = createQuery(() => membersQuery(workspaceId, membersSeed));
  const invites = createQuery(() => invitesQuery(workspaceId, showInvites, invitesSeed));
  const pending = $derived((invites.data ?? []).filter((i) => i.status === "pending").length);
  const href = $derived(
    showLink && pageExists("/w/[workspaceId]/members")
      ? pathOf("/w/[workspaceId]/members", { workspaceId })
      : null
  );
</script>

<BoardCard
  title={m.board_members_title()}
  description={members.data ? m.board_members_count({ count: members.data.length }) : undefined}
  {href}
  linkLabel={m.board_members_all()}
  testid="card-members"
>
  <AsyncView query={members} messages={workspaceMessages}>
    {#snippet success(list)}
      <ul class="flex flex-col gap-2">
        {#each list.slice(0, 5) as member (member.user_id)}
          {@const name = member.name ?? member.email ?? m.member_unnamed()}
          <li class="flex items-center gap-3 text-sm">
            <MemberAvatar {name} url={member.avatar_url ?? null} />
            <span class="min-w-0 flex-1 truncate">
              {name}
              {#if member.user_id === userId}
                <span class="text-text-secondary">{m.member_you()}</span>
              {/if}
            </span>
            <span class="text-xs text-text-secondary">
              {roleLabel(member.role) ?? m.state_unknown()}
            </span>
          </li>
        {/each}
      </ul>
      {#if showInvites && invites.data && pending > 0}
        <p class="text-sm text-text-secondary" data-testid="pending-invites">
          {m.board_members_invites({ count: pending })}
        </p>
      {/if}
    {/snippet}
  </AsyncView>
</BoardCard>
