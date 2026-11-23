<script lang="ts">
  import { useQueryClient } from "@tanstack/svelte-query";
  import { toast } from "svelte-sonner";
  import { browserClient, deleteWorkspace, workspace } from "#lib/api/index.ts";
  import Section from "#lib/components/page/Section.svelte";
  import TypedConfirmDialog from "#lib/components/typed-confirm/TypedConfirmDialog.svelte";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { m } from "#paraglide/messages.js";
  import { workspaceErrorText } from "../messages.ts";
  import { endWorkspaceAccess } from "./end-access.ts";

  // Delete (task 40, D14): the owner types the exact name. A `204` ends this browser's access as
  // leave does. A role refusal has already asked the layout to reload the role.

  let { workspaceId, name, id }: { workspaceId: string; name: string; id: string } = $props();

  const queryClient = useQueryClient();
  let open = $state(false);
  let problem = $state<string | null>(null);

  async function remove() {
    problem = null;
    try {
      await deleteWorkspace(browserClient(workspace(workspaceId)), workspaceId);
    } catch (error) {
      problem = workspaceErrorText(error);
      throw error;
    }
    toast.success(m.delete_done({ name }));
    await endWorkspaceAccess(queryClient, workspaceId);
  }
</script>

<div {id}>
  <Section title={m.delete_title()} description={m.delete_lead()} tone="danger">
    <Button
      variant="destructive"
      onclick={() => {
        problem = null;
        open = true;
      }}
    >
      {m.delete_action()}
    </Button>
  </Section>
</div>

<TypedConfirmDialog
  bind:open
  title={m.delete_confirm_title()}
  target={name}
  expected={name}
  consequence={m.delete_confirm_body()}
  confirmLabel={m.delete_action()}
  onConfirm={remove}
>
  {#if problem}<p role="alert" class="text-sm text-destructive">{problem}</p>{/if}
</TypedConfirmDialog>
