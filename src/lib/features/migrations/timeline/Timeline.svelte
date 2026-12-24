<script lang="ts">
  import GitCommitIcon from "@lucide/svelte/icons/git-commit-horizontal";
  import MapPinIcon from "@lucide/svelte/icons/map-pin";
  import PlusIcon from "@lucide/svelte/icons/plus";
  import type { MigrationResponse } from "#lib/api/index.ts";
  import RiskBadge from "#lib/components/badges/RiskBadge.svelte";
  import StatusBadge from "#lib/components/badges/StatusBadge.svelte";
  import EmptyState from "#lib/components/states/EmptyState.svelte";
  import Unknown from "#lib/components/states/Unknown.svelte";
  import { Badge } from "#lib/components/ui/badge/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import * as Select from "#lib/components/ui/select/index.ts";
  import * as ToggleGroup from "#lib/components/ui/toggle-group/index.ts";
  import * as Tooltip from "#lib/components/ui/tooltip/index.ts";
  import type { Access } from "#lib/domain/access/can.ts";
  import { formatAbsolute } from "#lib/domain/format/time.ts";
  import { rowActions, type LeaseView, type RowContext } from "#lib/domain/migrations/actions.ts";
  import { migrationRollbackBlocker } from "#lib/domain/migrations/revert.ts";
  import {
    displayStatus,
    isExternal,
    ORIGIN_VALUES,
    originLabel,
    originOf,
  } from "#lib/domain/migrations/vocab.ts";
  import { getLocale } from "#paraglide/runtime.js";
  import { m } from "#paraglide/messages.js";
  import {
    databaseHere,
    DEFAULT_FILTERS,
    filterRows,
    isFiltered,
    type OriginFilter,
    type ScopeFilter,
    type StatusFilter,
    type TimelineFilters,
  } from "./filters.ts";
  import { pendingOnActive } from "#lib/domain/migrations/apply-all.ts";
  import ApplyAllPanel from "../apply/ApplyAllPanel.svelte";
  import ApplyPanel from "../apply/ApplyPanel.svelte";
  import type { FlowStep } from "../apply/apply-flow.svelte.ts";
  import RollbackPanel from "../revert/RollbackPanel.svelte";
  import { usePanelHost } from "#lib/features/shell/panel.svelte.ts";
  import { goto } from "$app/navigation";
  import { pageExists, pathOf } from "#lib/features/shell/routes.ts";
  import HistoryDiffPanel from "./HistoryDiffPanel.svelte";
  import RowActions from "./RowActions.svelte";
  import TableFilter from "./TableFilter.svelte";
  import type { TimelineRows } from "./rows.svelte.ts";

  // The Timeline (Phase 6 task 22, D4, D5, D6): the rows in the order the server returned, which
  // is the order they run. Filters only hide rows, and say how many they hide, so the person never
  // mistakes a filtered list for the whole history. Every badge reads the row's own fields; a
  // status this build does not know shows the server's label and offers nothing (C48).

  let {
    workspaceId,
    connectionId,
    timeline,
    tableName,
    ontablechange,
    access,
    lease,
    onqueued,
  }: {
    workspaceId: string;
    connectionId: string;
    timeline: TimelineRows;
    tableName: string | null;
    ontablechange: (table: string | null) => void;
    access: { apply: Access; create: Access; revert: Access };
    lease: LeaseView;
    /** A queued apply's task id, so the lease knows it is this tab's own (D8, D13). */
    onqueued: (taskId: string) => void;
  } = $props();

  const host = usePanelHost();
  let applyingId = $state<string | null>(null);
  const applying = $derived(timeline.rows.find((row) => row.id === applyingId) ?? null);
  const firstPendingId = $derived(
    timeline.rows.find(
      (row) => row.execution_status === "pending" && row.is_active_series !== false
    )?.id ?? null
  );

  // Resolve needs the parsed statements and the conflict report, which the detail page reads.
  function openConflicts(id: string) {
    const path = pathOf("/w/[workspaceId]/c/[connectionId]/migrations/[migrationId]", {
      workspaceId,
      connectionId,
      migrationId: id,
    });
    // eslint-disable-next-line svelte/no-navigation-without-resolve -- pathOf localises it
    void goto(`${path}?tab=conflicts`);
  }

  function openApply(id: string) {
    const row = timeline.rows.find((r) => r.id === id);
    if (!host || !row) return;
    applyingId = id;
    host.open({
      id: `migration-apply:${id}`,
      title:
        row.execution_status === "failed"
          ? m.migrations_retry_title({ version: row.version })
          : m.migrations_apply_title({ version: row.version }),
      content: applyPanel,
      // A request in flight is the flow's to stop; leaving loses nothing the server has not kept.
      onClose: () => {
        if (host.current?.content !== applyPanel) applyingId = null;
      },
    });
  }

  // Roll back one row (Phase 6 task 72): the same slide-in panel as apply, with the rollback
  // panel for the row as the timeline holds it now.
  let rollingBackId = $state<string | null>(null);
  const rollingBack = $derived(timeline.rows.find((row) => row.id === rollingBackId) ?? null);
  function openRollback(id: string) {
    const row = timeline.rows.find((r) => r.id === id);
    if (!host || !row) return;
    rollingBackId = id;
    host.open({
      id: `migration-rollback:${id}`,
      title: m.revert_rollback_title({ version: row.version }),
      content: rollbackPanel,
      onClose: () => {
        if (host.current?.content !== rollbackPanel) rollingBackId = null;
      },
    });
  }

  // Apply all (task 33) works on the pending rows loaded when it opened: what the person saw.
  const pending = $derived(pendingOnActive(timeline.rows));
  let applyAllFor = $state.raw<MigrationResponse[] | null>(null);

  // "Compare schema at these points" (Phase 6 task 63): the menu picks the first row, then
  // the second, and the panel opens. The earlier row in the timeline is `from`, whichever
  // order they were picked in, so the diff always runs forward.
  let compareFrom = $state<MigrationResponse | null>(null);
  let historyDiffFor = $state<{ from: MigrationResponse; to: MigrationResponse } | null>(null);

  function pickComparePoint(id: string): void {
    const row = timeline.rows.find((candidate) => candidate.id === id);
    if (!row) return;
    if (compareFrom?.id === row.id) {
      compareFrom = null;
      return;
    }
    if (!compareFrom) {
      compareFrom = row;
      return;
    }
    const order = (candidate: MigrationResponse) =>
      timeline.rows.findIndex((other) => other.id === candidate.id);
    const [from, to] = order(compareFrom) <= order(row) ? [compareFrom, row] : [row, compareFrom];
    historyDiffFor = { from, to };
    compareFrom = null;
    openHistoryDiff();
  }

  function openHistoryDiff(): void {
    if (!host || !historyDiffFor) return;
    const { from, to } = historyDiffFor;
    host.open({
      id: `migration-history-diff:${from.id}:${to.id}`,
      title: m.migrations_compare_points(),
      content: historyDiffPanel,
      onClose: () => {
        if (host.current?.content !== historyDiffPanel) historyDiffFor = null;
      },
    });
  }

  function openApplyAll() {
    if (!host) return;
    applyAllFor = pending;
    host.open({
      id: "migration-apply-all",
      title: m.migrations_apply_all_title(),
      content: applyAllPanel,
      onClose: () => {
        if (host.current?.content !== applyAllPanel) applyAllFor = null;
      },
    });
  }

  function settledAll(step: FlowStep, ids: string[]) {
    if (step.kind === "applied") for (const next of step.rows) timeline.patch(next);
    else if (step.kind === "queued") {
      onqueued(step.taskId);
      // The job marks its rows; read them back rather than guess their status (D7).
      for (const id of ids) void timeline.refetchRow(id).catch(() => {});
    }
  }

  function settled(step: FlowStep, row: MigrationResponse) {
    if (step.kind === "applied") for (const next of step.rows) timeline.patch(next);
    else if (step.kind === "registered") void timeline.refetchRow(step.migrationId ?? row.id);
    else if (step.kind === "queued") onqueued(step.taskId);
  }

  let filters = $state<TimelineFilters>({ ...DEFAULT_FILTERS });

  const locale = getLocale();
  const formatTime = (iso: string) => formatAbsolute(iso, undefined, locale) ?? iso;
  const ctx = $derived<RowContext>({ ...access, lease, formatTime });

  const view = $derived(filterRows(timeline.rows, filters));
  const marker = $derived(databaseHere(view.shown, timeline.hasMore));

  // Under All branches each branch keeps one rail colour, in the order branches first appear.
  const RAIL = ["bg-chart-1", "bg-chart-2", "bg-chart-3", "bg-chart-4", "bg-chart-5"];
  const railOf = $derived.by(() => {
    // A plain record: it is rebuilt whole on each change, never mutated in place.
    const seen: Record<string, string> = {};
    let next = 0;
    for (const row of timeline.rows) {
      const key = row.series_id ?? "";
      if (!Object.hasOwn(seen, key)) seen[key] = RAIL[next++ % RAIL.length];
    }
    return seen;
  });

  const STATUS_OPTIONS: { value: StatusFilter; label: () => string }[] = [
    { value: "all", label: m.migrations_status_all },
    { value: "pending", label: m.migrations_status_pending },
    { value: "applied", label: m.migrations_status_applied },
    { value: "failed", label: m.migrations_status_failed },
    { value: "other", label: m.migrations_status_other },
  ];
  const statusLabel = $derived(
    STATUS_OPTIONS.find((option) => option.value === filters.status)?.label() ?? ""
  );
  const originShown = $derived(
    filters.origin === "all" ? m.migrations_origin_all() : originLabel(filters.origin)
  );

  /** The node on the rail, by `execution_status`; the badge beside it carries the word (C29). */
  function nodeClass(row: MigrationResponse): string {
    if (row.rolled_back_at) return "border-2 border-border-strong bg-surface";
    switch (row.execution_status) {
      case "applied":
        return "bg-success";
      case "failed":
        return "bg-error";
      case "pending":
        return "border-2 border-info bg-surface";
      default:
        return "border-2 border-dashed border-border-strong bg-surface";
    }
  }

  function waitsFor(row: MigrationResponse): string[] {
    if (row.execution_status !== "pending") return [];
    const apply = rowActions(row, ctx).find((action) => action.id === "apply");
    // The viewer's own access is not something the migration waits for; it is said on the menu.
    return (apply?.reasons ?? []).filter((r) => r.code !== "access").map((r) => r.label);
  }
</script>

<section aria-label={m.migrations_timeline_label()} data-testid="timeline">
  <div
    class="mb-3 flex flex-wrap items-center gap-3"
    role="group"
    aria-label={m.migrations_filters_label()}
  >
    <ToggleGroup.Root
      type="single"
      value={filters.scope}
      onValueChange={(next) => next && (filters.scope = next as ScopeFilter)}
      aria-label={m.migrations_scope_label()}
      variant="outline"
    >
      <ToggleGroup.Item value="active" data-testid="scope-active"
        >{m.migrations_scope_active()}</ToggleGroup.Item
      >
      <ToggleGroup.Item value="all" data-testid="scope-all"
        >{m.migrations_scope_all()}</ToggleGroup.Item
      >
    </ToggleGroup.Root>

    <Select.Root
      type="single"
      value={filters.status}
      onValueChange={(next) => next && (filters.status = next as StatusFilter)}
    >
      <Select.Trigger
        class="w-40"
        aria-label={m.migrations_status_label()}
        data-testid="status-filter">{statusLabel}</Select.Trigger
      >
      <Select.Content>
        {#each STATUS_OPTIONS as option (option.value)}
          <Select.Item value={option.value} label={option.label()} />
        {/each}
      </Select.Content>
    </Select.Root>

    <Select.Root
      type="single"
      value={filters.origin}
      onValueChange={(next) => next && (filters.origin = next as OriginFilter)}
    >
      <Select.Trigger
        class="w-44"
        aria-label={m.migrations_origin_label()}
        data-testid="origin-filter">{originShown}</Select.Trigger
      >
      <Select.Content>
        <Select.Item value="all" label={m.migrations_origin_all()} />
        {#each ORIGIN_VALUES as origin (origin)}
          <Select.Item value={origin} label={originLabel(origin)} />
        {/each}
      </Select.Content>
    </Select.Root>

    <TableFilter {workspaceId} {connectionId} value={tableName} onchange={ontablechange} />

    <div class="ml-auto flex flex-wrap gap-2">
      {#if access.revert.allowed && pageExists("/w/[workspaceId]/c/[connectionId]/migrations/revert")}
        <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- pathOf localises it -->
        <Button
          variant="outline"
          href={pathOf("/w/[workspaceId]/c/[connectionId]/migrations/revert", {
            workspaceId,
            connectionId,
          })}
          data-testid="revert-link"
        >
          {m.revert_title()}
        </Button>
      {/if}
      {#if access.create.allowed && pageExists("/w/[workspaceId]/c/[connectionId]/migrations/new")}
        <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- pathOf localises it -->
        <Button
          variant="outline"
          href={pathOf("/w/[workspaceId]/c/[connectionId]/migrations/new", {
            workspaceId,
            connectionId,
          })}
          data-testid="new-migration-link"
        >
          <PlusIcon aria-hidden="true" />
          {m.migrations_new()}
        </Button>
      {/if}
      {#if access.apply.allowed || access.apply.presentation === "disabled"}
        <Tooltip.Hint text={access.apply.allowed ? undefined : access.apply.blocker.label}>
          <Button
            disabled={!access.apply.allowed || (pending.length === 0 && !timeline.hasMore)}
            onclick={openApplyAll}
            data-testid="apply-all-open"
          >
            {m.migrations_apply_all()}
            {#if pending.length > 0}<Badge variant="secondary">{pending.length}</Badge>{/if}
          </Button>
        </Tooltip.Hint>
      {/if}
    </div>
  </div>

  {#if view.hidden > 0}
    <p
      class="mb-3 flex flex-wrap items-center gap-2 text-sm text-text-secondary"
      data-testid="hidden-count"
    >
      {m.migrations_hidden({ count: view.hidden })}
      <Button
        variant="link"
        size="sm"
        class="h-auto p-0"
        onclick={() => (filters = { ...DEFAULT_FILTERS })}>{m.migrations_clear_filters()}</Button
      >
    </p>
  {/if}

  {#if timeline.rows.length === 0}
    <EmptyState
      icon={GitCommitIcon}
      title={m.migrations_empty_title()}
      description={m.migrations_empty_description()}
    />
  {:else if view.shown.length === 0}
    <EmptyState icon={GitCommitIcon} title={m.migrations_filtered_empty()}>
      {#snippet action()}
        {#if isFiltered(filters)}
          <Button variant="outline" size="sm" onclick={() => (filters = { ...DEFAULT_FILTERS })}
            >{m.migrations_clear_filters()}</Button
          >
        {/if}
      {/snippet}
    </EmptyState>
  {:else}
    <ol class="relative" data-testid="timeline-rows">
      {#if marker === -1}{@render here()}{/if}
      {#each view.shown as row, index (row.id)}
        {@const shown = displayStatus(row)}
        {@const origin = originOf(row.generated_by)}
        {@const waits = waitsFor(row)}
        {@const actions = shown.known ? rowActions(row, ctx) : []}
        <li
          id={`migration-${row.id}`}
          class="relative flex scroll-mt-20 gap-3 pb-1"
          data-testid={`row-${row.id}`}
          data-status={row.execution_status}
        >
          <div class="relative flex w-5 shrink-0 justify-center" aria-hidden="true">
            <span
              class={[
                "absolute top-0 bottom-0 w-0.5",
                filters.scope === "all"
                  ? (railOf[row.series_id ?? ""] ?? "bg-border")
                  : "bg-border",
              ]}
            ></span>
            <span class={["relative mt-4 size-3 rounded-full", nodeClass(row)]}></span>
          </div>
          <div class="min-w-0 flex-1 rounded-lg border border-border bg-card p-3">
            <div class="flex flex-wrap items-center gap-2">
              {#if shown.known}
                <StatusBadge kind="migration" value={shown.status} />
              {:else if shown.label}
                <Badge variant="outline" data-testid="unknown-status">{shown.label}</Badge>
              {:else}
                <!-- No label from the server: Unknown, never the raw value or "?" (D5, C43). -->
                <Unknown />
              {/if}
              <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- pathOf localises it -->
              <a
                class="min-w-0 font-medium break-words hover:underline"
                href={pathOf("/w/[workspaceId]/c/[connectionId]/migrations/[migrationId]", {
                  workspaceId,
                  connectionId,
                  migrationId: row.id,
                })}>{row.label ?? row.version}</a
              >
              <span class="font-mono text-xs text-text-secondary">{row.version}</span>
              {#if compareFrom?.id === row.id}
                <Badge variant="outline" data-testid="compare-first-point"
                  >{m.migrations_compare_first_point()}</Badge
                >
              {/if}
              <div class="ml-auto">
                <RowActions
                  {workspaceId}
                  {connectionId}
                  {row}
                  {actions}
                  ondeleted={(id) => timeline.remove(id)}
                  onapply={openApply}
                  onrollback={openRollback}
                  onresolve={openConflicts}
                  oncompare={pickComparePoint}
                  comparePicked={compareFrom?.id === row.id}
                />
              </div>
            </div>
            <div class="mt-2 flex flex-wrap items-center gap-2 text-xs">
              {#if row.series_name}
                <Badge variant="secondary" class="gap-1">
                  {#if filters.scope === "all"}
                    <span
                      class={["size-2 rounded-full", railOf[row.series_id ?? ""] ?? "bg-border"]}
                      aria-hidden="true"
                    ></span>
                  {/if}
                  {row.series_name}
                </Badge>
              {/if}
              <span class="text-xs text-text-secondary">{originLabel(origin)}</span>
              {#if isExternal(row)}
                <Badge variant="outline" class="border-warning-border" data-testid="external"
                  >{m.migrations_external()}</Badge
                >
              {/if}
              {#if row.is_baseline && origin !== "baseline"}<Badge variant="outline"
                  >{m.migrations_baseline()}</Badge
                >{/if}
              {#if row.has_conflict}
                <Badge variant="outline" class="border-error-border"
                  >{m.migrations_conflict_row()}</Badge
                >
              {/if}
              <RiskBadge level={row.risk_level} reasons={row.risk_reasons} />
              {#if row.required_approvals != null}
                <span data-testid="approvals"
                  >{m.migrations_approvals({
                    received: String(row.received_approvals ?? 0),
                    required: String(row.required_approvals),
                  })}</span
                >
              {/if}
              <span class="text-text-secondary">
                {#if row.rolled_back_at}
                  {m.migrations_rolled_back_at({ when: formatTime(row.rolled_back_at) })}
                {:else if row.applied_at}
                  {m.migrations_applied_at({ when: formatTime(row.applied_at) })}
                {:else}
                  {m.migrations_created_at({ when: formatTime(row.created_at) })}
                {/if}
              </span>
            </div>
            {#if row.error}
              <p
                class="mt-2 rounded border border-error-border bg-error-subtle px-2 py-1 font-mono text-xs break-words text-foreground"
                data-testid="row-error"
              >
                {row.error}
              </p>
            {/if}
            {#if row.execution_status === "applied" && migrationRollbackBlocker(row)}
              <!-- The record itself refuses a rollback (2026-12-13): the reason, in words. -->
              <p class="mt-2 text-xs text-text-secondary" data-testid="row-rollback-blocked">
                {m.revert_rollback_blocked({ reason: migrationRollbackBlocker(row) ?? "" })}
              </p>
            {/if}
            {#if row.execution_status === "superseded"}
              <p class="mt-2 text-xs text-text-secondary">{m.migrations_superseded()}</p>
            {/if}
            {#if waits.length > 0}
              <div class="mt-2 text-xs" data-testid="waits-for">
                <span class="font-medium">{m.migrations_waits_for()}:</span>
                <ul class="inline-flex flex-wrap gap-x-3 gap-y-0.5">
                  {#each waits as reason, i (i)}
                    <li>{reason}</li>
                  {/each}
                </ul>
              </div>
            {/if}
          </div>
        </li>
        {#if marker === index}{@render here()}{/if}
      {/each}
    </ol>

    {#if timeline.hasMore}
      <div class="mt-3 flex flex-col items-center gap-2">
        {#if timeline.error && !timeline.loadingMore}
          <p role="alert" class="text-sm text-destructive">{m.migrations_load_more_failed()}</p>
        {/if}
        <Button
          variant="outline"
          disabled={timeline.loadingMore}
          onclick={() => timeline.loadMore()}
          data-testid="load-more"
          >{timeline.loadingMore ? m.migrations_loading_more() : m.migrations_load_more()}</Button
        >
      </div>
    {/if}
  {/if}
</section>

{#snippet historyDiffPanel()}
  {#if historyDiffFor}
    {#key `${historyDiffFor.from.id}:${historyDiffFor.to.id}`}
      <HistoryDiffPanel
        {workspaceId}
        {connectionId}
        fromVersion={historyDiffFor.from.version}
        toVersion={historyDiffFor.to.version}
      />
    {/key}
  {/if}
{/snippet}

{#snippet applyPanel()}
  {#if applying}
    {#key applying.id}
      <ApplyPanel
        {workspaceId}
        {connectionId}
        row={applying}
        {ctx}
        {firstPendingId}
        onsettled={settled}
        onclose={() => host?.close()}
      />
    {/key}
  {/if}
{/snippet}

{#snippet rollbackPanel()}
  {#if rollingBack}
    {#key rollingBack.id}
      <RollbackPanel
        {workspaceId}
        {connectionId}
        row={rollingBack}
        onsettled={settled}
        onclose={() => host?.close()}
      />
    {/key}
  {/if}
{/snippet}

{#snippet applyAllPanel()}
  {#if applyAllFor}
    <ApplyAllPanel
      {workspaceId}
      {connectionId}
      pending={applyAllFor}
      hasMore={timeline.hasMore}
      {ctx}
      {firstPendingId}
      onsettled={settledAll}
      onclose={() => host?.close()}
    />
  {/if}
{/snippet}

{#snippet here()}
  <li class="my-2 flex items-center gap-3" data-testid="database-here">
    <div class="flex w-5 shrink-0 justify-center" aria-hidden="true">
      <MapPinIcon class="size-4 text-brand" />
    </div>
    <div class="flex flex-1 items-center gap-2 text-xs font-medium text-foreground">
      <span>{m.migrations_db_here()}</span>
      <span class="h-px flex-1 bg-brand-border" aria-hidden="true"></span>
    </div>
  </li>
{/snippet}
