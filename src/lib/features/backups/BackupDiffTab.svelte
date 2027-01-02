<script lang="ts">
  import AlertTriangleIcon from "@lucide/svelte/icons/alert-triangle";
  import GitCompareArrowsIcon from "@lucide/svelte/icons/git-compare-arrows";
  import LoaderCircleIcon from "@lucide/svelte/icons/loader-circle";
  import {
    browserClient,
    classifyBackupFailure,
    diffBackups,
    workspace,
    type BackupDiffResponse,
    type BackupListItem,
  } from "#lib/api/index.ts";
  import CodeView from "#lib/components/code/CodeView.svelte";
  import * as Alert from "#lib/components/ui/alert/index.ts";
  import { Badge } from "#lib/components/ui/badge/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { Label } from "#lib/components/ui/label/index.ts";
  import * as Select from "#lib/components/ui/select/index.ts";
  import { formatAbsolute } from "#lib/domain/format/time.ts";
  import { m } from "#paraglide/messages.js";
  import { getLocale } from "#paraglide/runtime.js";

  let {
    workspaceId,
    connectionId,
    backups,
  }: {
    workspaceId: string;
    connectionId: string;
    backups: readonly BackupListItem[];
  } = $props();

  const id = $props.id();
  const locale = $derived(getLocale());
  const scope = $derived(workspace(workspaceId));

  const calyphBackups = $derived(
    backups.filter((b) => b.format === "calyph" && b.status === "completed")
  );

  let olderId = $state("");
  let newerId = $state("");
  let busy = $state(false);
  let errorText = $state<string | null>(null);
  let result = $state<BackupDiffResponse | null>(null);
  let diffController: AbortController | null = null;

  $effect(() => {
    if (!olderId && calyphBackups.length >= 2) {
      olderId = calyphBackups[1]!.id;
    }
    if (!newerId && calyphBackups.length >= 1) {
      newerId = calyphBackups[0]!.id;
    }
  });

  $effect(() => {
    void olderId;
    void newerId;
    diffController?.abort();
    result = null;
    errorText = null;
  });

  $effect(() => {
    return () => {
      diffController?.abort();
    };
  });

  function labelFor(backupId: string): string {
    const found = calyphBackups.find((b) => b.id === backupId);
    return found
      ? `${found.label} (${formatAbsolute(found.created_at, undefined, locale)})`
      : "Choose backup";
  }

  async function runCompare() {
    if (busy || !olderId || !newerId || olderId === newerId) return;
    diffController?.abort();
    const controller = new AbortController();
    diffController = controller;
    busy = true;
    errorText = null;
    try {
      const diff = await diffBackups(
        browserClient(scope),
        connectionId,
        {
          backup_a_id: olderId,
          backup_b_id: newerId,
        },
        controller.signal
      );
      if (controller.signal.aborted) return;
      result = diff;
    } catch (failure) {
      if (controller.signal.aborted) return;
      errorText = classifyBackupFailure(failure).message;
    } finally {
      if (diffController === controller) diffController = null;
      busy = false;
    }
  }
</script>

<div class="flex flex-col gap-4" data-testid="backup-diff-tab">
  {#if calyphBackups.length < 2}
    <p class="text-sm text-text-secondary" data-testid="backup-diff-empty">
      {m.backup_diff_need_two()}
    </p>
  {:else}
    <div class="flex flex-wrap items-end gap-3">
      <div class="flex min-w-56 flex-col gap-1.5">
        <Label for="{id}-older">{m.backup_diff_older()}</Label>
        <Select.Root
          type="single"
          bind:value={olderId}
          disabled={busy || calyphBackups.length === 0}
        >
          <Select.Trigger id="{id}-older" class="w-full" data-testid="diff-older-select">
            {labelFor(olderId)}
          </Select.Trigger>
          <Select.Content>
            {#each calyphBackups as item (item.id)}
              <Select.Item value={item.id} label={item.label}>
                {item.label}
              </Select.Item>
            {/each}
          </Select.Content>
        </Select.Root>
      </div>

      <div class="flex min-w-56 flex-col gap-1.5">
        <Label for="{id}-newer">{m.backup_diff_newer()}</Label>
        <Select.Root
          type="single"
          bind:value={newerId}
          disabled={busy || calyphBackups.length === 0}
        >
          <Select.Trigger id="{id}-newer" class="w-full" data-testid="diff-newer-select">
            {labelFor(newerId)}
          </Select.Trigger>
          <Select.Content>
            {#each calyphBackups as item (item.id)}
              <Select.Item value={item.id} label={item.label}>
                {item.label}
              </Select.Item>
            {/each}
          </Select.Content>
        </Select.Root>
      </div>

      <Button
        type="button"
        disabled={busy || !olderId || !newerId || olderId === newerId}
        onclick={runCompare}
        data-testid="diff-compare-btn"
      >
        {#if busy}
          <LoaderCircleIcon class="size-4 animate-spin" aria-hidden="true" />
        {:else}
          <GitCompareArrowsIcon class="size-4" aria-hidden="true" />
        {/if}
        {m.backup_diff_compare()}
      </Button>
    </div>
  {/if}

  {#if errorText}
    <Alert.Root variant="destructive">
      <AlertTriangleIcon class="size-4" aria-hidden="true" />
      <Alert.Description>{errorText}</Alert.Description>
    </Alert.Root>
  {/if}

  {#if result}
    <div class="flex flex-col gap-4" data-testid="backup-diff-result">
      {#if result.has_destructive_changes}
        <Alert.Root variant="destructive" data-testid="backup-diff-destructive-alert">
          <AlertTriangleIcon class="size-4" aria-hidden="true" />
          <Alert.Title>{m.backup_diff_destructive_warning()}</Alert.Title>
          <Alert.Description>{result.summary}</Alert.Description>
        </Alert.Root>
      {:else}
        <p class="text-sm text-text-secondary">{result.summary}</p>
      {/if}

      {#if result.changes.length === 0}
        <p class="text-sm text-text-secondary">{m.backup_diff_empty()}</p>
      {:else}
        <ul class="flex flex-col gap-2">
          {#each result.changes as change, idx (`${change.table_name}:${change.object_name}:${idx}`)}
            <li
              class="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3 text-sm"
            >
              <div class="flex flex-col gap-0.5">
                <div class="flex flex-wrap items-center gap-2">
                  <span class="font-mono font-medium">{change.table_name}.{change.object_name}</span
                  >
                  <Badge variant="outline">{change.kind}</Badge>
                </div>
                {#if change.detail}
                  <span class="text-xs text-text-secondary">{change.detail}</span>
                {/if}
              </div>
              {#if change.is_destructive}
                <Badge variant="destructive">Destructive</Badge>
              {/if}
            </li>
          {/each}
        </ul>
      {/if}

      {#if result.up_sql}
        <div class="flex flex-col gap-1.5">
          <h3 class="text-sm font-medium">Forward SQL</h3>
          <CodeView code={result.up_sql} label="Forward schema diff SQL" />
        </div>
      {/if}

      {#if result.down_sql}
        <div class="flex flex-col gap-1.5">
          <h3 class="text-sm font-medium">Rollback SQL</h3>
          <CodeView code={result.down_sql} label="Rollback schema diff SQL" />
        </div>
      {/if}
    </div>
  {/if}
</div>
