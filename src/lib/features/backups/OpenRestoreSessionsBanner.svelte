<script lang="ts">
  import RotateCwIcon from "@lucide/svelte/icons/rotate-cw";
  import StatusBadge from "#lib/components/badges/StatusBadge.svelte";
  import * as Alert from "#lib/components/ui/alert/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import type { RestoreSessionResponse } from "#lib/api/index.ts";
  import { isRestoreSessionTerminal } from "#lib/domain/backups/backup.ts";
  import { formatAbsolute } from "#lib/domain/format/time.ts";
  import { pathOf } from "#lib/features/shell/routes.ts";
  import { m } from "#paraglide/messages.js";
  import { getLocale } from "#paraglide/runtime.js";

  let {
    workspaceId,
    connectionId,
    sessions,
  }: {
    workspaceId: string;
    connectionId: string;
    sessions: readonly RestoreSessionResponse[];
  } = $props();

  const locale = $derived(getLocale());
  const activeSessions = $derived(sessions.filter((s) => !isRestoreSessionTerminal(s.state)));
</script>

{#if activeSessions.length > 0}
  <Alert.Root data-testid="open-restore-sessions-banner">
    <RotateCwIcon class="size-4" aria-hidden="true" />
    <Alert.Title>{m.backup_open_sessions_title()}</Alert.Title>
    <Alert.Description class="mt-2 flex flex-col gap-2">
      {#each activeSessions as session (session.id)}
        <div
          class="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-surface px-3 py-2 text-sm"
        >
          <div class="flex flex-wrap items-center gap-2">
            <StatusBadge kind="restore" value={session.state} />
            <span class="font-mono text-xs">{session.strategy}</span>
            <span class="text-xs text-text-secondary">
              {formatAbsolute(session.updated_at, undefined, locale)}
            </span>
          </div>
          <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- pathOf localizes route href -->
          <Button
            size="sm"
            variant="outline"
            href={`${pathOf("/w/[workspaceId]/c/[connectionId]/backups/[backupId]/restore", { workspaceId, connectionId, backupId: session.source_backup_id })}?session=${encodeURIComponent(session.id)}`}
            data-testid={`resume-restore-${session.id}`}
          >
            {m.backup_open_sessions_resume()}
          </Button>
        </div>
      {/each}
    </Alert.Description>
  </Alert.Root>
{/if}
