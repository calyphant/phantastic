<script lang="ts">
  import { createQuery } from "@tanstack/svelte-query";
  import {
    browserClient,
    listApplyWindows,
    workspace,
    type ApplyWindowResponse,
    type WorkspaceRole,
  } from "#lib/api/index.ts";
  import { Badge } from "#lib/components/ui/badge/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import EmptyState from "#lib/components/states/EmptyState.svelte";
  import ErrorState from "#lib/components/states/ErrorState.svelte";
  import { Skeleton } from "#lib/components/ui/skeleton/index.ts";
  import {
    isWorkspaceWindow,
    shortTime,
    weekdayNames,
    windowRiskLabel,
    windowSegments,
  } from "#lib/domain/migrations/windows.ts";
  import { presentError } from "#lib/features/errors/present.ts";
  import { migrationsKeys } from "#lib/features/migrations/keys.ts";
  import WindowEditor from "#lib/features/migrations/governance/WindowEditor.svelte";
  import { m } from "#paraglide/messages.js";

  // Apply windows (Phase 6 task 51, D21): the list as returned, and the weekly grid, Monday
  // first, in each window's own IANA time zone. An end before the start crosses midnight, so the
  // window is drawn on two days. A window with no connection is workspace-wide. The editor
  // (task 52) opens for admins; everyone else reads the grid and the list.

  let {
    workspaceId,
    connectionId,
    role,
  }: {
    workspaceId: string;
    connectionId: string;
    role: WorkspaceRole | null;
  } = $props();

  const scope = $derived(workspace(workspaceId));
  const isAdmin = $derived(role === "owner" || role === "admin");
  const days = weekdayNames();
  const filters = { sort_by: "created_at" as const, limit: 100 };

  const query = createQuery(() => ({
    queryKey: migrationsKeys.windows(scope, connectionId, filters),
    queryFn: ({ signal }: { signal: AbortSignal }) =>
      listApplyWindows(browserClient(scope), connectionId, filters, signal),
  }));
  const windows = $derived(query.data?.items ?? []);

  /** The window being edited, or `"new"` for a fresh one; null when the editor is closed. */
  let editing: ApplyWindowResponse | "new" | null = $state(null);

  const segmentLabel = (window: ApplyWindowResponse, day: number) =>
    `${window.name}, ${days[day]}, ${shortTime(window.start_time)} to ${shortTime(window.end_time)}`;
</script>

<section data-testid="apply-windows" class="grid gap-4">
  <div class="flex flex-wrap items-start justify-between gap-2">
    <p class="text-sm text-text-secondary">{m.governance_windows_lead()}</p>
    {#if isAdmin}
      <Button onclick={() => (editing = "new")} data-testid="window-new">
        {m.governance_windows_new()}
      </Button>
    {/if}
  </div>

  {#if query.isPending}
    <Skeleton class="h-64 w-full" data-testid="apply-windows-loading" />
  {:else if query.isError}
    <ErrorState
      error={presentError(query.error, {}, { operation: "read" })}
      onRetry={() => void query.refetch()}
    />
  {:else if windows.length === 0}
    <EmptyState title={m.governance_windows_empty_list()} />
  {:else}
    <div
      role="group"
      aria-label={m.governance_windows_grid_label()}
      data-testid="apply-windows-grid"
      class="overflow-x-auto"
    >
      <div class="grid min-w-175 grid-cols-7 gap-px">
        {#each days as day, index (index)}
          <div class="bg-surface px-2 py-1 text-center text-xs font-medium text-text-secondary">
            {day}
          </div>
        {/each}
      </div>
      <div class="grid min-w-175 grid-cols-7 gap-px" style="grid-template-rows: repeat(48, 14px);">
        {#each windows as window (window.id)}
          {#each windowSegments(window) as segment (segment.day + "-" + segment.startMinutes)}
            {#if isAdmin}
              <button
                type="button"
                class="min-w-0 overflow-hidden rounded-sm bg-primary px-1 text-left text-[10px] leading-3.5 text-primary-foreground hover:bg-primary-hover focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-primary"
                style="grid-column: {segment.day + 1}; grid-row: {Math.floor(
                  segment.startMinutes / 30
                ) + 1} / {Math.ceil(segment.endMinutes / 30) + 1};"
                aria-label={segmentLabel(window, segment.day)}
                data-testid={`window-cell-${window.id}-${segment.day}-${segment.startMinutes}`}
                onclick={() => (editing = window)}
              >
                {window.name}
              </button>
            {:else}
              <div
                class="min-w-0 overflow-hidden rounded-sm bg-primary px-1 text-[10px] leading-3.5 text-primary-foreground"
                style="grid-column: {segment.day + 1}; grid-row: {Math.floor(
                  segment.startMinutes / 30
                ) + 1} / {Math.ceil(segment.endMinutes / 30) + 1};"
                data-testid={`window-cell-${window.id}-${segment.day}-${segment.startMinutes}`}
              >
                {window.name}
              </div>
            {/if}
          {/each}
        {/each}
      </div>
    </div>

    <ul class="grid gap-3" data-testid="apply-windows-list">
      {#each windows as window (window.id)}
        <li
          class="grid gap-1 rounded-xl border bg-surface p-4"
          data-testid={`window-row-${window.id}`}
        >
          <div class="flex flex-wrap items-center gap-2">
            <span class="font-medium">{window.name}</span>
            {#if window.is_active}
              <span class="text-xs text-text-secondary">{m.governance_windows_active()}</span>
            {:else}
              <Badge variant="outline">{m.governance_windows_inactive()}</Badge>
            {/if}
            {#if isWorkspaceWindow(window)}
              <span class="text-xs text-text-secondary">{m.governance_windows_workspace()}</span>
            {/if}
          </div>
          <p class="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-sm text-text-secondary">
            <span>{window.timezone}</span>
            <span>{window.days_of_week.map((day) => days[day]).join(", ")}</span>
            <span>{shortTime(window.start_time)}–{shortTime(window.end_time)}</span>
          </p>
          <p class="text-sm text-text-secondary">
            {windowRiskLabel(window.applies_to_risk_levels)}
          </p>
          {#if isAdmin}
            <div>
              <Button
                variant="outline"
                onclick={() => (editing = window)}
                data-testid={`window-edit-${window.id}`}
              >
                {m.governance_window_edit_title()}
              </Button>
            </div>
          {/if}
        </li>
      {/each}
    </ul>
  {/if}

  {#if editing}
    <WindowEditor
      {workspaceId}
      {connectionId}
      window={editing === "new" ? null : editing}
      onSaved={() => query.refetch()}
      onCancel={() => (editing = null)}
    />
  {/if}
</section>
