<script lang="ts">
  import DatabaseBackupIcon from "@lucide/svelte/icons/database-backup";
  import { createQuery } from "@tanstack/svelte-query";
  import { browserClient, listCompletedBackups, workspace } from "#lib/api/index.ts";
  import * as Alert from "#lib/components/ui/alert/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import * as RadioGroup from "#lib/components/ui/radio-group/index.ts";
  import { Label } from "#lib/components/ui/label/index.ts";
  import { formatAbsolute } from "#lib/domain/format/time.ts";
  import { getLocale } from "#paraglide/runtime.js";
  import { m } from "#paraglide/messages.js";
  import { migrationsKeys } from "../keys.ts";
  import type { BackupChoice } from "./apply-flow.svelte.ts";

  // The backup a gate asks for (Phase 6 task 29, D12): back up first (`auto_backup`) or use a
  // completed backup of this connection, newest first. Whether one is fresh enough is the
  // server's answer (`BACKUP_TOO_OLD`), never computed here: the freshness rule is shown beside
  // the list only so the person can pick well.

  let {
    workspaceId,
    connectionId,
    message,
    tooOld,
    freshnessMinutes,
    busy,
    onchoose,
  }: {
    workspaceId: string;
    connectionId: string;
    message: string;
    tooOld: boolean;
    freshnessMinutes: number | null;
    busy: boolean;
    onchoose: (choice: BackupChoice) => void;
  } = $props();

  const scope = $derived(workspace(workspaceId));
  const backups = createQuery(() => ({
    queryKey: migrationsKeys.backups(scope, connectionId),
    queryFn: ({ signal }: { signal: AbortSignal }) =>
      listCompletedBackups(browserClient(scope), connectionId, signal),
  }));

  let picked = $state<string>("");
  const locale = getLocale();
</script>

<div class="grid gap-3" data-testid="backup-step">
  <Alert.Root>
    <DatabaseBackupIcon aria-hidden="true" />
    <Alert.Title
      >{tooOld ? m.migrations_backup_too_old() : m.migrations_backup_needed()}</Alert.Title
    >
    <Alert.Description>{message}</Alert.Description>
  </Alert.Root>

  <Button disabled={busy} onclick={() => onchoose({ auto: true })} data-testid="backup-auto"
    >{m.migrations_backup_auto()}</Button
  >

  <fieldset class="grid gap-2">
    <legend class="mb-1 text-sm font-medium">{m.migrations_backup_pick()}</legend>
    {#if freshnessMinutes != null}
      <p class="text-xs text-text-secondary">
        {m.migrations_backup_freshness({ minutes: String(freshnessMinutes) })}
      </p>
    {/if}
    {#if backups.status === "pending"}
      <p class="text-sm text-text-secondary" aria-busy="true">{m.migrations_backup_loading()}</p>
    {:else if backups.status === "error"}
      <p role="alert" class="text-sm text-destructive">{m.migrations_backup_list_failed()}</p>
    {:else if backups.data.length === 0}
      <p class="text-sm text-text-secondary">{m.migrations_backup_none()}</p>
    {:else}
      <RadioGroup.Root bind:value={picked} class="grid gap-2" data-testid="backup-list">
        {#each backups.data as backup (backup.id)}
          <div class="flex items-center gap-2">
            <RadioGroup.Item value={backup.id} id={`backup-${backup.id}`} />
            <Label for={`backup-${backup.id}`} class="font-normal">
              <span>{backup.label}</span>
              <span class="text-xs text-text-secondary"
                >{formatAbsolute(backup.completed_at ?? backup.created_at, undefined, locale)}</span
              >
            </Label>
          </div>
        {/each}
      </RadioGroup.Root>
      <Button
        variant="outline"
        disabled={busy || picked === ""}
        onclick={() => onchoose({ id: picked })}
        data-testid="backup-use">{m.migrations_backup_use()}</Button
      >
    {/if}
  </fieldset>
</div>
