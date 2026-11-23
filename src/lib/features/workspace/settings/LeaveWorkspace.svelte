<script lang="ts">
  import { useQueryClient } from "@tanstack/svelte-query";
  import { toast } from "svelte-sonner";
  import { browserClient, isApiError, leaveMembership, workspace } from "#lib/api/index.ts";
  import ConfirmDialog from "#lib/components/confirm/ConfirmDialog.svelte";
  import Section from "#lib/components/page/Section.svelte";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { pageExists, pathOf } from "#lib/features/shell/routes.ts";
  import { m } from "#paraglide/messages.js";
  import { isSoleOwner, workspaceErrorText } from "../messages.ts";
  import { endWorkspaceAccess } from "./end-access.ts";

  // Leave (task 39, D11, D14). A `404` means the person is already not a member: the end is the
  // same. A sole owner is refused with a `400`, which links to transfer and delete.

  let {
    workspaceId,
    name,
    deleteAnchor,
  }: { workspaceId: string; name: string; deleteAnchor: string | null } = $props();

  const queryClient = useQueryClient();
  let open = $state(false);
  let problem = $state<string | null>(null);
  let soleOwner = $state(false);
  const membersHref = $derived(
    pageExists("/w/[workspaceId]/members")
      ? pathOf("/w/[workspaceId]/members", { workspaceId })
      : null
  );

  async function leave(signal: AbortSignal) {
    problem = null;
    soleOwner = false;
    try {
      await leaveMembership(browserClient(workspace(workspaceId)), workspaceId);
    } catch (error) {
      if (signal.aborted) throw error;
      if (!(isApiError(error) && error.status === 404)) {
        soleOwner = isSoleOwner(error);
        problem = workspaceErrorText(error);
        throw error;
      }
    }
    toast.success(m.leave_left({ name }));
    await endWorkspaceAccess(queryClient, workspaceId);
  }
</script>

<Section title={m.leave_title()} description={m.leave_lead()} tone="danger">
  <div class="flex flex-col gap-3">
    {#if soleOwner && !open}
      <div role="alert" class="flex flex-col gap-2 text-sm" data-testid="sole-owner">
        <p>{problem}</p>
        <p class="flex flex-wrap gap-3">
          <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- built by pathOf -->
          {#if membersHref}<a class="underline" href={membersHref}>{m.leave_transfer()}</a>{/if}
          {#if deleteAnchor}<a class="underline" href={deleteAnchor}>{m.leave_delete()}</a>{/if}
        </p>
      </div>
    {/if}
    <Button
      variant="outline"
      class="self-start border-destructive/60"
      onclick={() => {
        problem = null;
        soleOwner = false;
        open = true;
      }}
    >
      {m.leave_action()}
    </Button>
  </div>
</Section>

<ConfirmDialog
  bind:open
  title={m.leave_confirm_title()}
  target={name}
  consequence={m.leave_lead()}
  confirmLabel={m.leave_action()}
  onConfirm={leave}
>
  {#if problem}<p role="alert" class="text-sm text-destructive">{problem}</p>{/if}
</ConfirmDialog>
