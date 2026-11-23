<script lang="ts">
  import { useQueryClient } from "@tanstack/svelte-query";
  import { toast } from "svelte-sonner";
  import { invalidate } from "$app/navigation";
  import { browserClient, renameWorkspace, workspace } from "#lib/api/index.ts";
  import Section from "#lib/components/page/Section.svelte";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import { Label } from "#lib/components/ui/label/index.ts";
  import { WORKSPACE_ROLE } from "#lib/features/access/freshness.ts";
  import { createIntentMutation } from "#lib/features/query/intent-mutation.svelte.ts";
  import { workspacesKeys } from "#lib/features/workspaces/keys.ts";
  import { m } from "#paraglide/messages.js";
  import { workspaceKeys } from "../keys.ts";
  import { workspaceErrorText } from "../messages.ts";

  // Rename (task 36). Trimmed, 1 to 120 characters. The answer's `slug` is ignored: URLs stay on
  // ids (D13). Success refreshes the shell's name (layout data) and the account's list.

  let { workspaceId, name, canRename }: { workspaceId: string; name: string; canRename: boolean } =
    $props();

  const queryClient = useQueryClient();
  const id = $props.id();
  // The field starts from the name the page was loaded with, and keeps the person's edits.
  // svelte-ignore state_referenced_locally
  let value = $state(name);
  let fieldError = $state<string | null>(null);
  let formError = $state<string | null>(null);
  let note = $state<string | null>(null);

  const rename = createIntentMutation(
    (next: string) => renameWorkspace(browserClient(workspace(workspaceId)), workspaceId, next),
    { idempotent: false }
  );

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    if (rename.pending || !canRename) return;
    const next = value.trim();
    fieldError = next.length === 0 ? m.rename_empty() : next.length > 120 ? m.rename_long() : null;
    formError = null;
    note = null;
    if (fieldError) return;
    try {
      const answer = await rename.submit(next);
      value = answer.name;
      if (!answer.changed) {
        note = m.rename_unchanged();
        return;
      }
      toast.success(m.rename_saved({ name: answer.name }));
      await Promise.all([
        invalidate(WORKSPACE_ROLE),
        queryClient.invalidateQueries({ queryKey: workspaceKeys.detail(workspaceId) }),
        queryClient.invalidateQueries({ queryKey: workspacesKeys.list() }),
      ]);
    } catch (error) {
      formError = workspaceErrorText(error, { operation: "mutation", fields: ["name"] });
    }
  }
</script>

<Section title={m.rename_title()} description={m.rename_lead()}>
  <form id="{id}-form" class="flex flex-col gap-2" onsubmit={submit} novalidate>
    <Label for="{id}-name">{m.rename_label()}</Label>
    <Input
      id="{id}-name"
      bind:value
      maxlength={120}
      autocomplete="off"
      readonly={!canRename}
      aria-invalid={fieldError ? true : undefined}
      aria-describedby={fieldError ? `${id}-error` : undefined}
    />
    {#if fieldError}<p id="{id}-error" class="text-xs text-destructive">{fieldError}</p>{/if}
    {#if formError}<p role="alert" class="text-sm text-destructive">{formError}</p>{/if}
    {#if note}<p role="status" class="text-sm text-text-secondary">{note}</p>{/if}
  </form>
  {#snippet footer()}
    {#if canRename}
      <Button type="submit" form="{id}-form" disabled={rename.pending} aria-busy={rename.pending}>
        {rename.pending ? m.rename_saving() : m.rename_save()}
      </Button>
    {/if}
  {/snippet}
</Section>
