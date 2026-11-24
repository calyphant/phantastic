<script lang="ts">
  import { useQueryClient } from "@tanstack/svelte-query";
  import { onDestroy } from "svelte";
  import { SvelteMap } from "svelte/reactivity";
  import { toast } from "svelte-sonner";
  import {
    browserClient,
    isApiError,
    resendInvite,
    revokeInvite,
    workspace,
    type PendingInviteItem,
    type WorkspaceRole,
  } from "#lib/api/index.ts";
  import ConfirmDialog from "#lib/components/confirm/ConfirmDialog.svelte";
  import { Badge } from "#lib/components/ui/badge/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import * as Table from "#lib/components/ui/table/index.ts";
  import { ROLE_RANK } from "#lib/domain/access/actions.ts";
  import { formatRelative } from "#lib/domain/format/time.ts";
  import { roleLabel } from "#lib/features/workspaces/labels.ts";
  import { m } from "#paraglide/messages.js";
  import { getLocale } from "#paraglide/runtime.js";
  import { workspaceKeys } from "../keys.ts";
  import { workspaceErrorText } from "../messages.ts";
  import { createWait } from "../retry-after.svelte.ts";

  // The open invitations (task 24). Resend on pending and expired rows, Revoke on pending ones.
  // A row whose role is at or above the viewer's has no actions (teams.md). A `404` on either
  // means the invite is already gone: the row goes, and nothing is wrong.

  let {
    workspaceId,
    myRole,
    invites,
    canManage,
  }: {
    workspaceId: string;
    myRole: WorkspaceRole;
    invites: PendingInviteItem[];
    /** `can("invites.manage")`. */
    canManage: boolean;
  } = $props();

  const queryClient = useQueryClient();
  const client = $derived(browserClient(workspace(workspaceId)));
  const now = Date.now();
  const when = (iso: string) => formatRelative(iso, now, getLocale()) ?? iso;
  const actionable = (invite: PendingInviteItem) =>
    canManage &&
    Object.hasOwn(ROLE_RANK, invite.role) &&
    ROLE_RANK[invite.role] < ROLE_RANK[myRole];

  const STATUS = {
    pending: m.invites_status_pending,
    expired: m.invites_status_expired,
  } satisfies Record<PendingInviteItem["status"], () => string>;

  const drop = (inviteId: string) => {
    queryClient.setQueryData<PendingInviteItem[]>(workspaceKeys.invites(workspaceId), (list) =>
      list?.filter((i) => i.id !== inviteId)
    );
    void queryClient.invalidateQueries({ queryKey: workspaceKeys.invites(workspaceId) });
  };

  // Resend: one flight per row, and a 429 or 503 holds that row's button until `Retry-After`
  // passes, or 30 seconds when the answer has no such header (`createWait`).
  let resending = $state<string | null>(null);
  const waits = new SvelteMap<string, ReturnType<typeof createWait>>();
  const waitOf = (inviteId: string) => waits.get(inviteId);
  onDestroy(() => waits.forEach((w) => w.dispose()));

  async function resend(invite: PendingInviteItem) {
    if (resending) return;
    resending = invite.id;
    try {
      await resendInvite(client, workspaceId, invite.id);
      toast.success(m.invite_resent({ email: invite.email }));
      void queryClient.invalidateQueries({ queryKey: workspaceKeys.invites(workspaceId) });
    } catch (error) {
      if (isApiError(error) && error.status === 404) {
        drop(invite.id);
        toast.info(m.invite_gone());
      } else {
        if (isApiError(error) && (error.status === 429 || error.status === 503)) {
          const wait = waits.get(invite.id) ?? createWait();
          wait.start(error.retryAfter);
          waits.set(invite.id, wait);
        }
        toast.error(workspaceErrorText(error));
      }
    } finally {
      resending = null;
    }
  }

  let target = $state<PendingInviteItem | null>(null);
  let open = $state(false);
  let problem = $state<string | null>(null);

  async function revoke(signal: AbortSignal) {
    const invite = target;
    if (!invite) return;
    problem = null;
    try {
      await revokeInvite(client, workspaceId, invite.id);
    } catch (error) {
      if (signal.aborted) throw error;
      if (!(isApiError(error) && error.status === 404)) {
        problem = workspaceErrorText(error);
        throw error;
      }
    }
    drop(invite.id);
    toast.success(m.invite_revoked({ email: invite.email }));
  }
</script>

<div class="overflow-x-auto rounded-xl border bg-surface">
  <Table.Root aria-label={m.invites_list_label()}>
    <Table.Header>
      <Table.Row>
        <Table.Head>{m.invites_col_email()}</Table.Head>
        <Table.Head>{m.members_col_role()}</Table.Head>
        <Table.Head>{m.invites_col_status()}</Table.Head>
        <Table.Head>{m.invites_col_sent()}</Table.Head>
        <Table.Head>{m.invites_col_expires()}</Table.Head>
        <Table.Head><span class="sr-only">{m.members_col_actions()}</span></Table.Head>
      </Table.Row>
    </Table.Header>
    <Table.Body>
      {#each invites as invite (invite.id)}
        {@const wait = waitOf(invite.id)}
        <Table.Row data-testid="invite-row">
          <Table.Cell class="font-medium">{invite.email}</Table.Cell>
          <Table.Cell>{roleLabel(invite.role) ?? m.state_unknown()}</Table.Cell>
          <Table.Cell>
            <Badge variant="outline">{(STATUS[invite.status] ?? m.state_unknown)()}</Badge>
          </Table.Cell>
          <Table.Cell>{when(invite.created_at)}</Table.Cell>
          <Table.Cell>{when(invite.expires_at)}</Table.Cell>
          <Table.Cell class="text-right">
            {#if actionable(invite)}
              <div class="flex justify-end gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  aria-label={m.invite_resend_named({ email: invite.email })}
                  disabled={resending !== null || (wait?.waiting ?? false)}
                  aria-busy={resending === invite.id}
                  onclick={() => void resend(invite)}
                >
                  {m.invite_resend()}
                </Button>
                {#if invite.status === "pending"}
                  <Button
                    variant="outline"
                    size="sm"
                    aria-label={m.invite_revoke_named({ email: invite.email })}
                    onclick={() => {
                      target = invite;
                      problem = null;
                      open = true;
                    }}
                  >
                    {m.invite_revoke()}
                  </Button>
                {/if}
              </div>
            {/if}
          </Table.Cell>
        </Table.Row>
      {/each}
    </Table.Body>
  </Table.Root>
</div>

<ConfirmDialog
  bind:open
  title={m.invite_revoke_title()}
  target={target?.email ?? ""}
  consequence={m.invite_revoke_body()}
  confirmLabel={m.invite_revoke()}
  onConfirm={revoke}
>
  {#if problem}<p role="alert" class="text-sm text-destructive">{problem}</p>{/if}
</ConfirmDialog>
