<script lang="ts">
  import { useQueryClient } from "@tanstack/svelte-query";
  import AlertTriangleIcon from "@lucide/svelte/icons/alert-triangle";
  import LoaderCircleIcon from "@lucide/svelte/icons/loader-circle";
  import { toast } from "svelte-sonner";
  import {
    browserClient,
    classifyBackupFailure,
    createBackup,
    workspace,
    type BackupFailure,
  } from "#lib/api/index.ts";
  import * as Alert from "#lib/components/ui/alert/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { Checkbox } from "#lib/components/ui/checkbox/index.ts";
  import * as Dialog from "#lib/components/ui/dialog/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import { Label } from "#lib/components/ui/label/index.ts";
  import * as Select from "#lib/components/ui/select/index.ts";
  import { backupKeys } from "#lib/features/backups/keys.ts";
  import { m } from "#paraglide/messages.js";

  let {
    open = $bindable(false),
    workspaceId,
    connectionId,
    onCreated,
    onSuggestDeletions,
  }: {
    open?: boolean;
    workspaceId: string;
    connectionId: string;
    onCreated?: (backupId: string) => void;
    onSuggestDeletions?: (backupIds: string[]) => void;
  } = $props();

  const id = $props.id();
  const queryClient = useQueryClient();
  const scope = $derived(workspace(workspaceId));

  let label = $state(`manual-${new Date().toISOString().slice(0, 10)}`);
  let format = $state<"calyph" | "sql">("calyph");
  let schemaOnly = $state(false);
  let busy = $state(false);
  let refusal = $state<BackupFailure | null>(null);
  let flight: AbortController | null = null;

  $effect(() => {
    if (!open) return;
    refusal = null;
    label = `manual-${new Date().toISOString().slice(0, 10)}`;
  });

  function onOpenChange(next: boolean) {
    // Keep dialog open while backup creation POST is in flight to prevent uncertain state (C15, C25).
    if (!next && busy) return;
    open = next;
  }

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    if (busy) return;
    const trimmed = label.trim();
    if (!trimmed) return;

    refusal = null;
    busy = true;
    const controller = new AbortController();
    flight = controller;

    try {
      const created = await createBackup(
        browserClient(scope),
        connectionId,
        {
          label: trimmed,
          format,
          schema_only: schemaOnly,
        },
        controller.signal
      );
      await queryClient.invalidateQueries({ queryKey: backupKeys.list(scope, connectionId) });
      toast.success(m.backup_created_toast());
      open = false;
      onCreated?.(created.id);
    } catch (failure) {
      if (controller.signal.aborted) return;
      refusal = classifyBackupFailure(failure);
    } finally {
      if (flight === controller) flight = null;
      busy = false;
    }
  }
</script>

<Dialog.Root {open} {onOpenChange}>
  <Dialog.Content class="sm:max-w-md" showCloseButton={!busy} data-testid="create-backup-dialog">
    <Dialog.Header>
      <Dialog.Title>{m.backup_new()}</Dialog.Title>
      <Dialog.Description>{m.backup_lead()}</Dialog.Description>
    </Dialog.Header>

    <form class="flex flex-col gap-4" onsubmit={submit}>
      {#if busy}
        <p class="text-xs text-text-secondary" role="status">{m.confirm_cannot_stop()}</p>
      {/if}
      {#if refusal}
        <Alert.Root variant="destructive" data-testid="create-backup-error">
          <AlertTriangleIcon class="size-4" aria-hidden="true" />
          <Alert.Title>
            {refusal.kind === "admission" ? m.backup_admission_title() : refusal.message}
          </Alert.Title>
          <Alert.Description class="flex flex-col gap-2">
            {#if refusal.kind === "admission"}
              <p>{refusal.message}</p>
              {#if refusal.admission.suggestedDeletions.length > 0}
                <div class="flex flex-col gap-1">
                  <p class="text-xs font-medium">{m.backup_admission_suggested()}</p>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onclick={() => {
                      if (refusal?.kind === "admission") {
                        onSuggestDeletions?.(
                          refusal.admission.suggestedDeletions.map((s) => s.backupId)
                        );
                        open = false;
                      }
                    }}
                    data-testid="highlight-suggested-deletions"
                  >
                    Highlight {refusal.admission.suggestedDeletions.length} oldest backup(s)
                  </Button>
                </div>
              {/if}
            {/if}
          </Alert.Description>
        </Alert.Root>
      {/if}

      <div class="flex flex-col gap-1.5">
        <Label for="{id}-label">{m.backup_label()}</Label>
        <Input
          id="{id}-label"
          bind:value={label}
          placeholder={m.backup_label_placeholder()}
          disabled={busy}
          required
          data-testid="create-backup-label"
        />
      </div>

      <div class="flex flex-col gap-1.5">
        <Label for="{id}-format">{m.backup_format()}</Label>
        <Select.Root
          type="single"
          value={format}
          disabled={busy}
          onValueChange={(next) => {
            if (next === "calyph" || next === "sql") format = next;
          }}
        >
          <Select.Trigger id="{id}-format" class="w-full" data-testid="create-backup-format">
            {format === "calyph" ? m.backup_format_calyph() : m.backup_format_sql()}
          </Select.Trigger>
          <Select.Content>
            <Select.Item value="calyph" label={m.backup_format_calyph()}>
              {m.backup_format_calyph()}
            </Select.Item>
            <Select.Item value="sql" label={m.backup_format_sql()}>
              {m.backup_format_sql()}
            </Select.Item>
          </Select.Content>
        </Select.Root>
      </div>

      <label class="flex items-center gap-2 text-sm">
        <Checkbox
          bind:checked={schemaOnly}
          disabled={busy}
          data-testid="create-backup-schema-only"
        />
        {m.backup_schema_only()}
      </label>

      <Dialog.Footer>
        <Button type="button" variant="outline" disabled={busy} onclick={() => onOpenChange(false)}>
          {m.confirm_cancel()}
        </Button>
        <Button type="submit" disabled={busy || !label.trim()} data-testid="create-backup-submit">
          {#if busy}
            <LoaderCircleIcon class="size-4 animate-spin" aria-hidden="true" />
            {m.backup_creating()}
          {:else}
            {m.backup_new()}
          {/if}
        </Button>
      </Dialog.Footer>
    </form>
  </Dialog.Content>
</Dialog.Root>
