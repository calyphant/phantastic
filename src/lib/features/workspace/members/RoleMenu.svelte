<script lang="ts">
  import { useQueryClient } from "@tanstack/svelte-query";
  import { toast } from "svelte-sonner";
  import {
    browserClient,
    changeMemberRole,
    isApiError,
    workspace,
    type WorkspaceMemberItem,
    type WorkspaceRole,
  } from "#lib/api/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import * as DropdownMenu from "#lib/components/ui/dropdown-menu/index.ts";
  import { rolesBelow } from "#lib/domain/access/actions.ts";
  import { roleName } from "#lib/domain/access/can.ts";
  import { m } from "#paraglide/messages.js";
  import { workspaceKeys } from "../keys.ts";
  import { workspaceErrorText } from "../messages.ts";

  // Change a member's role (task 25). The caller shows this only on rows ranked below the viewer;
  // the choices are `rolesBelow(myRole)` (D4) and the request carries `role` only. A refusal on
  // role has already asked the layout to reload it; the roster is read again either way. A `404`
  // means the member left: the row goes.

  let {
    workspaceId,
    myRole,
    member,
    name,
  }: {
    workspaceId: string;
    myRole: WorkspaceRole;
    member: WorkspaceMemberItem;
    name: string;
  } = $props();

  const queryClient = useQueryClient();
  const choices = $derived(rolesBelow(myRole).filter((role) => role !== member.role));
  let busy = $state(false);

  async function change(role: WorkspaceRole) {
    if (busy) return;
    busy = true;
    try {
      await changeMemberRole(
        browserClient(workspace(workspaceId)),
        workspaceId,
        member.user_id,
        role
      );
      queryClient.setQueryData<WorkspaceMemberItem[]>(workspaceKeys.members(workspaceId), (list) =>
        list?.map((row) => (row.user_id === member.user_id ? { ...row, role } : row))
      );
      toast.success(m.role_changed({ name, role: roleName(role) }));
    } catch (error) {
      if (isApiError(error) && error.status === 404) {
        queryClient.setQueryData<WorkspaceMemberItem[]>(
          workspaceKeys.members(workspaceId),
          (list) => list?.filter((row) => row.user_id !== member.user_id)
        );
        toast.info(m.ws_error_member_gone());
      } else {
        toast.error(workspaceErrorText(error));
      }
    } finally {
      busy = false;
      void queryClient.invalidateQueries({ queryKey: workspaceKeys.members(workspaceId) });
    }
  }
</script>

{#if choices.length > 0}
  <DropdownMenu.Root>
    <DropdownMenu.Trigger>
      {#snippet child({ props })}
        <Button
          {...props}
          variant="outline"
          size="sm"
          disabled={busy}
          aria-busy={busy}
          aria-label={m.role_change_named({ name })}
        >
          {m.role_change()}
        </Button>
      {/snippet}
    </DropdownMenu.Trigger>
    <DropdownMenu.Content align="end">
      {#each choices as role (role)}
        <DropdownMenu.Item onSelect={() => void change(role)}>{roleName(role)}</DropdownMenu.Item>
      {/each}
    </DropdownMenu.Content>
  </DropdownMenu.Root>
{/if}
