<script lang="ts">
  import { useQueryClient } from "@tanstack/svelte-query";
  import { toast } from "svelte-sonner";
  import {
    browserClient,
    isApiError,
    removeMember,
    workspace,
    type WorkspaceMemberItem,
  } from "#lib/api/index.ts";
  import ConfirmDialog from "#lib/components/confirm/ConfirmDialog.svelte";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { m } from "#paraglide/messages.js";
  import { workspaceKeys } from "../keys.ts";
  import { workspaceErrorText } from "../messages.ts";

  // Remove a member (task 26). `204` and `404` both remove the row (the member is gone either
  // way); a role refusal has already asked the layout to reload the role (onRoleRefused).

  let {
    workspaceId,
    member,
    name,
  }: { workspaceId: string; member: WorkspaceMemberItem; name: string } = $props();

  const queryClient = useQueryClient();
  let open = $state(false);
  let problem = $state<string | null>(null);

  async function remove(signal: AbortSignal) {
    problem = null;
    try {
      await removeMember(browserClient(workspace(workspaceId)), workspaceId, member.user_id);
    } catch (error) {
      if (signal.aborted) throw error;
      if (!(isApiError(error) && error.status === 404)) {
        problem = workspaceErrorText(error);
        throw error;
      }
    }
    queryClient.setQueryData<WorkspaceMemberItem[]>(workspaceKeys.members(workspaceId), (list) =>
      list?.filter((row) => row.user_id !== member.user_id)
    );
    void queryClient.invalidateQueries({ queryKey: workspaceKeys.members(workspaceId) });
    toast.success(m.member_removed({ name }));
  }
</script>

<Button
  variant="outline"
  size="sm"
  aria-label={m.member_remove_named({ name })}
  onclick={() => {
    problem = null;
    open = true;
  }}
>
  {m.member_remove()}
</Button>

<ConfirmDialog
  bind:open
  title={m.member_remove_title()}
  target={name}
  consequence={m.member_remove_body()}
  confirmLabel={m.member_remove()}
  onConfirm={remove}
>
  {#if problem}<p role="alert" class="text-sm text-destructive">{problem}</p>{/if}
</ConfirmDialog>
