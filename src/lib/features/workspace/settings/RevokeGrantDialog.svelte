<script lang="ts">
  import { useQueryClient } from "@tanstack/svelte-query";
  import { toast } from "svelte-sonner";
  import {
    browserClient,
    isApiError,
    revokeSupportAccess,
    workspace,
    type SupportGrant,
  } from "#lib/api/index.ts";
  import ConfirmDialog from "#lib/components/confirm/ConfirmDialog.svelte";
  import { m } from "#paraglide/messages.js";
  import { workspaceKeys } from "../keys.ts";
  import { workspaceErrorText } from "../messages.ts";

  // Revoke one support grant (task 48), shared by the support-access page and the banner. `200`
  // reads the list again; `404 GRANT_NOT_FOUND` means it is already gone, and the row goes.

  let {
    open = $bindable(false),
    workspaceId,
    grant,
  }: { open?: boolean; workspaceId: string; grant: SupportGrant | null } = $props();

  const queryClient = useQueryClient();
  let problem = $state<string | null>(null);
  $effect(() => {
    if (open) problem = null;
  });

  async function revoke(signal: AbortSignal) {
    const target = grant;
    if (!target) return;
    try {
      await revokeSupportAccess(
        browserClient(workspace(workspaceId)),
        workspaceId,
        target.grant_id
      );
    } catch (error) {
      if (signal.aborted) throw error;
      if (!(isApiError(error) && error.status === 404)) {
        problem = workspaceErrorText(error);
        throw error;
      }
      queryClient.setQueryData<SupportGrant[]>(workspaceKeys.supportAccess(workspaceId), (list) =>
        list?.filter((g) => g.grant_id !== target.grant_id)
      );
    }
    void queryClient.invalidateQueries({ queryKey: workspaceKeys.supportAccess(workspaceId) });
    toast.success(m.support_revoked({ ticket: target.ticket }));
  }
</script>

<ConfirmDialog
  bind:open
  title={m.support_revoke_title()}
  target={grant?.ticket ?? ""}
  consequence={m.support_revoke_body()}
  confirmLabel={m.support_revoke()}
  onConfirm={revoke}
>
  {#if problem}<p role="alert" class="text-sm text-destructive">{problem}</p>{/if}
</ConfirmDialog>
