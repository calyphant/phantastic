<script lang="ts">
  import { useQueryClient } from "@tanstack/svelte-query";
  import AlertTriangleIcon from "@lucide/svelte/icons/alert-triangle";
  import LoaderCircleIcon from "@lucide/svelte/icons/loader-circle";
  import { toast } from "svelte-sonner";
  import {
    browserClient,
    classifyBackupFailure,
    importSignedBackup,
    workspace,
  } from "#lib/api/index.ts";
  import * as Alert from "#lib/components/ui/alert/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import * as Dialog from "#lib/components/ui/dialog/index.ts";
  import { Label } from "#lib/components/ui/label/index.ts";
  import { backupKeys } from "#lib/features/backups/keys.ts";
  import { m } from "#paraglide/messages.js";

  const MAX_IMPORT_BACKUP_BYTES = 5 * 1024 * 1024;

  let {
    open = $bindable(false),
    workspaceId,
    connectionId,
    onImported,
  }: {
    open?: boolean;
    workspaceId: string;
    connectionId: string;
    onImported?: (backupId: string) => void;
  } = $props();

  const id = $props.id();
  const queryClient = useQueryClient();
  const scope = $derived(workspace(workspaceId));

  let selectedFile = $state<File | null>(null);
  let busy = $state(false);
  let errorText = $state<string | null>(null);
  let flight: AbortController | null = null;

  const oversize = $derived(selectedFile !== null && selectedFile.size > MAX_IMPORT_BACKUP_BYTES);

  function onOpenChange(next: boolean) {
    // Keep dialog open while backup import POST is in flight to prevent uncertain state (C15, C25).
    if (!next && busy) return;
    open = next;
    if (!next) {
      errorText = null;
      selectedFile = null;
    }
  }

  function onFileInput(event: Event) {
    const target = event.currentTarget as HTMLInputElement;
    selectedFile = target.files?.[0] ?? null;
    errorText = null;
  }

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    if (busy || !selectedFile || oversize) return;

    busy = true;
    errorText = null;
    const controller = new AbortController();
    flight = controller;

    try {
      const imported = await importSignedBackup(
        browserClient(scope),
        connectionId,
        selectedFile,
        controller.signal
      );
      await queryClient.invalidateQueries({ queryKey: backupKeys.list(scope, connectionId) });
      toast.success(m.backup_import_success());
      open = false;
      onImported?.(imported.backup_id);
    } catch (failure) {
      if (controller.signal.aborted) return;
      errorText = classifyBackupFailure(failure).message;
    } finally {
      if (flight === controller) flight = null;
      busy = false;
    }
  }
</script>

<Dialog.Root {open} {onOpenChange}>
  <Dialog.Content class="sm:max-w-md" showCloseButton={!busy} data-testid="import-backup-dialog">
    <Dialog.Header>
      <Dialog.Title>{m.backup_import_title()}</Dialog.Title>
      <Dialog.Description>{m.backup_import_hint()}</Dialog.Description>
    </Dialog.Header>

    <form class="flex flex-col gap-4" onsubmit={submit}>
      {#if busy}
        <p class="text-xs text-text-secondary" role="status">{m.confirm_cannot_stop()}</p>
      {/if}
      {#if errorText || oversize}
        <Alert.Root variant="destructive" data-testid="import-backup-error">
          <AlertTriangleIcon class="size-4" aria-hidden="true" />
          <Alert.Description>
            {oversize ? m.backup_import_hint() : errorText}
          </Alert.Description>
        </Alert.Root>
      {/if}

      <div class="flex flex-col gap-1.5">
        <Label for="{id}-file">{m.backup_import_calyph()}</Label>
        <input
          id="{id}-file"
          type="file"
          accept=".calyph,.calyph.gz,.gz"
          disabled={busy}
          onchange={onFileInput}
          class="block w-full rounded-md border border-border bg-surface px-3 py-2 text-sm file:mr-3 file:rounded file:border-0 file:bg-muted file:px-2.5 file:py-1 file:text-xs file:font-medium"
          data-testid="import-backup-file"
        />
      </div>

      <Dialog.Footer>
        <Button type="button" variant="outline" disabled={busy} onclick={() => onOpenChange(false)}>
          {m.confirm_cancel()}
        </Button>
        <Button
          type="submit"
          disabled={busy || !selectedFile || oversize}
          data-testid="import-backup-submit"
        >
          {#if busy}
            <LoaderCircleIcon class="size-4 animate-spin" aria-hidden="true" />
          {/if}
          {m.backup_import_submit()}
        </Button>
      </Dialog.Footer>
    </form>
  </Dialog.Content>
</Dialog.Root>
