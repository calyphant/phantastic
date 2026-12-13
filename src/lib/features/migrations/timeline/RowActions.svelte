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

  // A row's menu (Phase 6 task 26, D6; task 72 adds Rollback). It offers only the actions whose
  // flow this build has: Apply and Retry (the apply panel, tasks 27 to 30), Rollback (the
  // rollback panel, task 72), Resolve and Split (task 36, each only when its page passes a
  // handler), "Compare schema at these points" (task 63, only when the timeline passes a
  // handler) and Delete. A disabled action keeps its reasons as visible text, not only a
  // tooltip (C24).

  let {
    workspaceId,
    connectionId,
    row,
    actions,
    ondeleted,
    onapply,
    onrollback,
    onresolve,
    onsplit,
    onexport,
    oncompare,
    comparePicked = false,
  }: {
    workspaceId: string;
    connectionId: string;
    row: MigrationResponse;
    actions: readonly RowAction[];
    ondeleted: (id: string) => void;
    /** Open the apply panel for this row. */
    onapply: (id: string) => void;
    /** Open the rollback panel for this row (task 72). */
    onrollback?: (id: string) => void;
    /** Resolve the row's conflict: a panel on the detail page, the Conflicts tab from the timeline. */
    onresolve?: (id: string) => void;
    /** Split the row; the detail page only, which has the parsed statements (D17). */
    onsplit?: (id: string) => void;
    /** Download the migration as a file (task 39); the detail page only. */
    onexport?: () => void;
    /** Pick this row as a point for "Compare schema at these points" (task 63); the timeline only. */
    oncompare?: (id: string) => void;
    /** This row is the first point picked. */
    comparePicked?: boolean;
  } = $props();

  const remove = $derived(actions.find((action) => action.id === "delete"));
  const apply = $derived(actions.find((action) => action.id === "apply" || action.id === "retry"));
  const rollback = $derived(onrollback && actions.find((action) => action.id === "rollback"));
  const resolve = $derived(onresolve && actions.find((action) => action.id === "resolve"));
  const split = $derived(onsplit && actions.find((action) => action.id === "split"));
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

{#snippet item(action: RowAction, label: string, testid: string, run: () => void)}
  <DropdownMenu.Item disabled={!action.enabled} onSelect={run} data-testid={testid}>
    <span class="grid">
      <span>{label}</span>
      {#each action.reasons as reason (reason.code)}
        <span class="text-xs text-text-secondary">{reason.label}</span>
      {/each}
    </span>
  </DropdownMenu.Item>
{/snippet}

{#if remove || apply || rollback || resolve || split || onexport || (oncompare && actions.length > 0)}
  <DropdownMenu.Root>
    <DropdownMenu.Trigger
      class="flex size-7 items-center justify-center rounded hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
      aria-label={m.migrations_actions_for({ version: row.version })}
      data-testid={`row-actions-${row.id}`}
    >
      <EllipsisIcon class="size-4" aria-hidden="true" />
    </DropdownMenu.Trigger>
    <DropdownMenu.Content align="end">
      {#if apply}
        <!-- Only an access refusal disables it: every other gate is shown in the panel. -->
        <DropdownMenu.Item
          disabled={apply.reasons.some((reason) => reason.code === "access")}
          onSelect={() => onapply(row.id)}
          data-testid="row-apply"
        >
          <span class="grid">
            <span>{apply.id === "retry" ? m.migrations_retry() : m.migrations_apply()}</span>
            {#each apply.reasons.filter((reason) => reason.code === "access") as reason (reason.code)}
              <span class="text-xs text-text-secondary">{reason.label}</span>
            {/each}
          </span>
        </DropdownMenu.Item>
      {/if}
      {#if rollback}
        {@render item(rollback, m.revert_rollback_run(), "row-rollback", () =>
          onrollback?.(row.id)
        )}
      {/if}
      {#if resolve}
        {@render item(resolve, m.migrations_resolve(), "row-resolve", () => onresolve?.(row.id))}
      {/if}
      {#if split}
        {@render item(split, m.migrations_split(), "row-split", () => onsplit?.(row.id))}
      {/if}
      {#if oncompare && actions.length > 0}
        <DropdownMenu.Item onSelect={() => oncompare?.(row.id)} data-testid="row-compare-points">
          <span class="grid">
            <span>{m.migrations_compare_points()}</span>
            {#if comparePicked}
              <span class="text-xs text-text-secondary">{m.migrations_compare_first_point()}</span>
            {/if}
          </span>
        </DropdownMenu.Item>
      {/if}
      {#if onexport}
        <DropdownMenu.Item onSelect={onexport} data-testid="row-export"
          >{m.migrations_export()}</DropdownMenu.Item
        >
      {/if}
      {#if remove}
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
      {/if}
    </DropdownMenu.Content>
  </DropdownMenu.Root>
{/if}

{#if remove}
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
