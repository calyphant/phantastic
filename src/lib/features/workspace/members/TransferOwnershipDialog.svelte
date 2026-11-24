<script lang="ts">
  import CrownIcon from "@lucide/svelte/icons/crown";
  import { useQueryClient } from "@tanstack/svelte-query";
  import { toast } from "svelte-sonner";
  import { invalidate } from "$app/navigation";
  import {
    browserClient,
    transferOwnership,
    workspace,
    type WorkspaceMemberItem,
  } from "#lib/api/index.ts";
  import * as Select from "#lib/components/ui/select/index.ts";
  import TypedConfirmDialog from "#lib/components/typed-confirm/TypedConfirmDialog.svelte";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { Label } from "#lib/components/ui/label/index.ts";
  import { WORKSPACE_ROLE } from "#lib/features/access/freshness.ts";
  import { workspacesKeys } from "#lib/features/workspaces/keys.ts";
  import { m } from "#paraglide/messages.js";
  import { workspaceKeys } from "../keys.ts";
  import { workspaceErrorText } from "../messages.ts";

  // Transfer ownership (task 27, D14): the owner picks another member and types that member's
  // name. On `200` the viewer is an admin: the layout's role and the roster are read again. The
  // backend revokes the old workspace token, and the existing refresh recovers it on the `401`.

  let {
    workspaceId,
    members,
    userId,
  }: { workspaceId: string; members: WorkspaceMemberItem[]; userId: string } = $props();

  const queryClient = useQueryClient();
  const id = $props.id();
  const nameOf = (member: WorkspaceMemberItem) => member.name ?? member.email ?? member.user_id;
  const others = $derived(members.filter((member) => member.user_id !== userId));
  let targetId = $state("");
  const target = $derived(others.find((member) => member.user_id === targetId) ?? null);
  let open = $state(false);
  let problem = $state<string | null>(null);

  async function transfer() {
    const chosen = target;
    if (!chosen) return;
    problem = null;
    try {
      await transferOwnership(browserClient(workspace(workspaceId)), workspaceId, chosen.user_id);
    } catch (error) {
      problem = workspaceErrorText(error);
      throw error;
    }
    toast.success(m.transfer_done({ name: nameOf(chosen) }));
    targetId = "";
    await Promise.all([
      invalidate(WORKSPACE_ROLE),
      queryClient.invalidateQueries({ queryKey: workspaceKeys.members(workspaceId) }),
      queryClient.invalidateQueries({ queryKey: workspacesKeys.list() }),
    ]);
  }
</script>

<section class="flex flex-col gap-3 rounded-xl border border-destructive/40 bg-surface p-4">
  <h2 class="text-[15px] font-medium">{m.transfer_open()}</h2>
  <p class="text-sm text-text-secondary">{m.transfer_body()}</p>
  {#if others.length === 0}
    <p class="text-sm text-text-secondary">{m.transfer_none()}</p>
  {:else}
    <div class="flex flex-wrap items-end gap-3">
      <div class="flex min-w-56 flex-col gap-2">
        <Label for="{id}-target">{m.transfer_pick()}</Label>
        <Select.Root type="single" bind:value={targetId}>
          <Select.Trigger id="{id}-target" class="w-full">
            {target ? nameOf(target) : m.transfer_pick_placeholder()}
          </Select.Trigger>
          <Select.Content>
            {#each others as member (member.user_id)}
              <Select.Item value={member.user_id} label={nameOf(member)}
                >{nameOf(member)}</Select.Item
              >
            {/each}
          </Select.Content>
        </Select.Root>
      </div>
      <Button
        variant="destructive"
        disabled={!target}
        onclick={() => {
          problem = null;
          open = true;
        }}
      >
        <CrownIcon aria-hidden="true" />{m.transfer_open()}
      </Button>
    </div>
  {/if}
</section>

<TypedConfirmDialog
  bind:open
  title={m.transfer_title()}
  target={target ? nameOf(target) : ""}
  expected={target ? nameOf(target) : ""}
  consequence={m.transfer_body()}
  confirmLabel={m.transfer_confirm()}
  confirmDisabled={!target}
  onConfirm={transfer}
>
  {#if problem}<p role="alert" class="text-sm text-destructive">{problem}</p>{/if}
</TypedConfirmDialog>
