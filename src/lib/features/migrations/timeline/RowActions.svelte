<script lang="ts">
  import EllipsisIcon from "@lucide/svelte/icons/ellipsis";
  import { toast } from "svelte-sonner";
  import {
    browserClient,
    deleteMigration,
    migrationRefusal,
    workspace,
    type MigrationResponse,
  } from "#lib/api/index.ts";
  import ConfirmDialog from "#lib/components/confirm/ConfirmDialog.svelte";
  import * as DropdownMenu from "#lib/components/ui/dropdown-menu/index.ts";
  import type { RowAction } from "#lib/domain/migrations/actions.ts";
  import { m } from "#paraglide/messages.js";

  // A row's menu (Phase 6 task 26, D6). It offers only the actions whose flow this build has:
  // Delete. Apply, Retry, Rollback and Resolve arrive with the apply flow (tasks 27 to 30); until
  // then their blockers are shown on the row as information, never as a button that goes nowhere.
  // A disabled action keeps its reasons as visible text, not only a tooltip (C24).

  let {
    workspaceId,
    connectionId,
    row,
    actions,
    ondeleted,
  }: {
    workspaceId: string;
    connectionId: string;
    row: MigrationResponse;
    actions: readonly RowAction[];
    ondeleted: (id: string) => void;
  } = $props();

  const remove = $derived(actions.find((action) => action.id === "delete"));
  let confirming = $state(false);
  let problem = $state<string | null>(null);

  async function confirm(signal: AbortSignal) {
    problem = null;
    try {
      await deleteMigration(browserClient(workspace(workspaceId)), connectionId, row.id, signal);
    } catch (error) {
      if (signal.aborted) throw error;
      const refusal = migrationRefusal(error);
      // The server's words, or its code when it sent none (D31); a network failure has neither.
      problem = refusal ? refusal.message || refusal.code : m.error_network();
      throw error;
    }
    ondeleted(row.id);
    toast.success(m.migrations_deleted({ version: row.version }));
  }
</script>

{#if remove}
  <DropdownMenu.Root>
    <DropdownMenu.Trigger
      class="flex size-7 items-center justify-center rounded hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
      aria-label={m.migrations_actions_for({ version: row.version })}
      data-testid={`row-actions-${row.id}`}
    >
      <EllipsisIcon class="size-4" aria-hidden="true" />
    </DropdownMenu.Trigger>
    <DropdownMenu.Content align="end">
      <DropdownMenu.Item
        variant="destructive"
        disabled={!remove.enabled}
        onSelect={() => {
          problem = null;
          confirming = true;
        }}
        data-testid="row-delete"
      >
        <span class="grid">
          <span>{m.migrations_delete()}</span>
          {#each remove.reasons as reason (reason.code)}
            <span class="text-xs text-text-secondary">{reason.label}</span>
          {/each}
        </span>
      </DropdownMenu.Item>
    </DropdownMenu.Content>
  </DropdownMenu.Root>

  <ConfirmDialog
    bind:open={confirming}
    title={m.migrations_delete_title()}
    target={row.label ? `${row.version} ${row.label}` : row.version}
    consequence={m.migrations_delete_consequence()}
    confirmLabel={m.migrations_delete()}
    onConfirm={confirm}
  >
    {#if problem}<p role="alert" class="text-sm text-destructive">{problem}</p>{/if}
  </ConfirmDialog>
{/if}
