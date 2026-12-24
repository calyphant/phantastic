<script lang="ts">
  import { createQuery } from "@tanstack/svelte-query";
  import { goto } from "$app/navigation";
  import { page } from "$app/state";
  import type { LimitsResponse, PendingInviteItem, WorkspaceMemberItem } from "#lib/api/index.ts";
  import AsyncView from "#lib/components/async-view/AsyncView.svelte";
  import PageHeader from "#lib/components/page/PageHeader.svelte";
  import * as Table from "#lib/components/ui/table/index.ts";
  import * as Tabs from "#lib/components/ui/tabs/index.ts";
  import { ROLE_RANK } from "#lib/domain/access/actions.ts";
  import { can, type AccessContext } from "#lib/domain/access/can.ts";
  import { formatRelative } from "#lib/domain/format/time.ts";
  import { limitsQuery } from "#lib/features/workspace/board/queries.ts";
  import InviteDialog from "#lib/features/workspace/members/InviteDialog.svelte";
  import InviteRows from "#lib/features/workspace/members/InviteRows.svelte";
  import MemberAvatar from "#lib/features/workspace/members/MemberAvatar.svelte";
  import { invitesQuery, membersQuery } from "#lib/features/workspace/members/queries.ts";
  import RemoveMember from "#lib/features/workspace/members/RemoveMember.svelte";
  import RoleMenu from "#lib/features/workspace/members/RoleMenu.svelte";
  import TransferOwnershipDialog from "#lib/features/workspace/members/TransferOwnershipDialog.svelte";
  import { workspaceMessages } from "#lib/features/workspace/messages.ts";
  import { seedOf, type Settled } from "#lib/features/workspace/settled.ts";
  import { roleLabel } from "#lib/features/workspaces/labels.ts";
  import { m } from "#paraglide/messages.js";
  import { getLocale } from "#paraglide/runtime.js";
  import type { PageProps } from "./$types";

  // Members (task 22): the roster for everyone, and for admins and owners the open invites, the
  // invite dialog and the row actions. Transfer is the owner's. Every control asks `can()` first.

  let { data }: PageProps = $props();

  const guest = $derived(data.access === "guest");
  const ctx = $derived<AccessContext>({ role: data.role, guest });
  const allowed = (action: Parameters<typeof can>[0]) => can(action, ctx).allowed;
  const myRole = $derived(data.role && Object.hasOwn(ROLE_RANK, data.role) ? data.role : null);

  const members = createQuery(() =>
    membersQuery(
      data.workspaceId,
      seedOf(data.members as Settled<WorkspaceMemberItem[]>, data.loadedAt)
    )
  );
  const invites = createQuery(() =>
    invitesQuery(
      data.workspaceId,
      allowed("invites.manage"),
      seedOf(data.invites as Settled<PendingInviteItem[]>, data.loadedAt)
    )
  );
  const limits = createQuery(() =>
    limitsQuery(
      data.workspaceId,
      allowed("members.invite"),
      seedOf(data.limits as Settled<LimitsResponse>, data.loadedAt)
    )
  );

  // `email: null` means "not visible to you" (teams.md): the column is left out, not left empty.
  const showEmail = $derived(allowed("members.manage"));
  const now = Date.now();
  const activeTab = $derived(
    page.url.searchParams.get("tab") === "invites" ? "invites" : "members"
  );

  function setTab(next: string) {
    const url = new URL(page.url.href);
    if (next === "invites") url.searchParams.set("tab", "invites");
    else url.searchParams.delete("tab");
    // eslint-disable-next-line svelte/no-navigation-without-resolve -- same pathname with updated query
    void goto(`${url.pathname}${url.search}`, { replace: true, reset: false });
  }

  const nameOf = (member: WorkspaceMemberItem) => member.name ?? member.email ?? m.member_unnamed();
  const below = (member: WorkspaceMemberItem) =>
    myRole !== null &&
    Object.hasOwn(ROLE_RANK, member.role) &&
    ROLE_RANK[member.role] < ROLE_RANK[myRole];
</script>

<PageHeader title={m.members_title()} lead={m.members_lead()}>
  {#snippet actions()}
    {#if myRole && allowed("members.invite")}
      <InviteDialog
        workspaceId={data.workspaceId}
        {myRole}
        members={members.data?.length ?? null}
        limits={limits.data}
        canChangePlan={allowed("billing.manage")}
      />
    {/if}
  {/snippet}
</PageHeader>

{#snippet roster()}
  <AsyncView
    query={members}
    messages={workspaceMessages}
    isEmpty={(list) => list.length === 0}
    emptyTitle={m.members_empty()}
  >
    {#snippet success(list)}
      <div class="overflow-x-auto rounded-xl border bg-surface">
        <Table.Root aria-label={m.members_list_label()}>
          <Table.Header>
            <Table.Row>
              <Table.Head>{m.members_col_member()}</Table.Head>
              {#if showEmail}<Table.Head>{m.members_col_email()}</Table.Head>{/if}
              <Table.Head>{m.members_col_role()}</Table.Head>
              <Table.Head>{m.members_col_joined()}</Table.Head>
              <Table.Head><span class="sr-only">{m.members_col_actions()}</span></Table.Head>
            </Table.Row>
          </Table.Header>
          <Table.Body>
            {#each list as member (member.user_id)}
              {@const name = nameOf(member)}
              <Table.Row data-testid="member-row">
                <Table.Cell>
                  <span class="flex items-center gap-3">
                    <MemberAvatar {name} url={member.avatar_url ?? null} />
                    <span class="font-medium">
                      {name}
                      {#if member.user_id === data.user?.id}
                        <span class="font-normal text-text-secondary">{m.member_you()}</span>
                      {/if}
                    </span>
                  </span>
                </Table.Cell>
                {#if showEmail}<Table.Cell>{member.email ?? ""}</Table.Cell>{/if}
                <Table.Cell>{roleLabel(member.role) ?? m.state_unknown()}</Table.Cell>
                <Table.Cell>
                  {formatRelative(member.joined_at, now, getLocale()) ?? member.joined_at}
                </Table.Cell>
                <Table.Cell class="text-right">
                  {#if myRole && allowed("members.manage") && below(member)}
                    <div class="flex justify-end gap-2">
                      <RoleMenu workspaceId={data.workspaceId} {myRole} {member} {name} />
                      <RemoveMember workspaceId={data.workspaceId} {member} {name} />
                    </div>
                  {/if}
                </Table.Cell>
              </Table.Row>
            {/each}
          </Table.Body>
        </Table.Root>
      </div>
      {#if data.user && allowed("workspace.transfer")}
        <div class="mt-6">
          <TransferOwnershipDialog
            workspaceId={data.workspaceId}
            members={list}
            userId={data.user.id}
          />
        </div>
      {/if}
    {/snippet}
  </AsyncView>
{/snippet}

{#if myRole && allowed("invites.manage")}
  <Tabs.Root value={activeTab} onValueChange={setTab}>
    <Tabs.List>
      <Tabs.Trigger value="members">{m.members_tab_members()}</Tabs.Trigger>
      <Tabs.Trigger value="invites">{m.members_tab_invites()}</Tabs.Trigger>
    </Tabs.List>
    <Tabs.Content value="members" class="mt-4">{@render roster()}</Tabs.Content>
    <Tabs.Content value="invites" class="mt-4">
      <AsyncView
        query={invites}
        messages={workspaceMessages}
        isEmpty={(list) => list.length === 0}
        emptyTitle={m.invites_empty()}
        emptyDescription={m.invites_empty_lead()}
      >
        {#snippet success(list)}
          <InviteRows
            workspaceId={data.workspaceId}
            {myRole}
            invites={list}
            canManage={allowed("invites.manage")}
          />
        {/snippet}
      </AsyncView>
    </Tabs.Content>
  </Tabs.Root>
{:else}
  {@render roster()}
{/if}
