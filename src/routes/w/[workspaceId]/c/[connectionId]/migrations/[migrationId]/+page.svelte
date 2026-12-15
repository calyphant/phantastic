<script lang="ts">
  import ArrowLeftIcon from "@lucide/svelte/icons/arrow-left";
  import { createQuery, useQueryClient } from "@tanstack/svelte-query";
  import { goto } from "$app/navigation";
  import { page } from "$app/state";
  import { toast } from "svelte-sonner";
  import {
    browserClient,
    exportMigration,
    getMigration,
    migrationRefusal,
    workspace,
    type MigrationResponse,
    type SplitMigrationResponse,
  } from "#lib/api/index.ts";
  import RiskBadge from "#lib/components/badges/RiskBadge.svelte";
  import StatusBadge from "#lib/components/badges/StatusBadge.svelte";
  import CodeView from "#lib/components/code/CodeView.svelte";
  import Unknown from "#lib/components/states/Unknown.svelte";
  import { Badge } from "#lib/components/ui/badge/index.ts";
  import { can, connectionAccess } from "#lib/domain/access/can.ts";
  import { formatAbsolute } from "#lib/domain/format/time.ts";
  import { rowActions, type RowContext } from "#lib/domain/migrations/actions.ts";
  import {
    migrationReversibilityLabel,
    migrationRollbackBlocker,
  } from "#lib/domain/migrations/revert.ts";
  import {
    displayStatus,
    isExternal,
    originLabel,
    originOf,
  } from "#lib/domain/migrations/vocab.ts";
  import { useConnection } from "#lib/features/connections/overview/queries.svelte.ts";
  import ApplyPanel from "#lib/features/migrations/apply/ApplyPanel.svelte";
  import RollbackPanel from "#lib/features/migrations/revert/RollbackPanel.svelte";
  import type { FlowStep } from "#lib/features/migrations/apply/apply-flow.svelte.ts";
  import ResolvePanel, {
    type Resolved,
  } from "#lib/features/migrations/resolve/ResolvePanel.svelte";
  import SplitPanel from "#lib/features/migrations/resolve/SplitPanel.svelte";
  import { downloadText } from "#lib/features/migrations/detail/download.ts";
  import ApprovalTab from "#lib/features/migrations/approval/ApprovalTab.svelte";
  import ConflictsTab from "#lib/features/migrations/detail/ConflictsTab.svelte";
  import HistoryTab from "#lib/features/migrations/detail/HistoryTab.svelte";
  import { migrationsKeys } from "#lib/features/migrations/keys.ts";
  import LeaseBanner from "#lib/features/migrations/LeaseBanner.svelte";
  import { connectionLease } from "#lib/features/migrations/lease.svelte.ts";
  import RowActions from "#lib/features/migrations/timeline/RowActions.svelte";
  import { patchRow } from "#lib/features/migrations/timeline/rows.svelte.ts";
  import { seedFromLoad } from "#lib/features/query/seed.ts";
  import { usePanelHost } from "#lib/features/shell/panel.svelte.ts";
  import { pathOf } from "#lib/features/shell/routes.ts";
  import { getLocale } from "#paraglide/runtime.js";
  import { m } from "#paraglide/messages.js";
  import type { PageProps } from "./$types";

  // One migration (Phase 6 task 34): its header with the row's actions, and the tabs SQL and
  // History, the open one in `?tab=` so a link opens it. The row is the one query the timeline
  // patches too, so an apply here and a frame there show the same state (D7). Conflicts (task
  // 35) and Approval (task 43) join while the row reports them.

  let { data }: PageProps = $props();

  const queryClient = useQueryClient();
  const scope = $derived(workspace(data.workspaceId));
  const live = useConnection(() => ({
    workspaceId: data.workspaceId,
    connection: data.connection,
    loadedAt: data.connectionLoadedAt,
  }));
  const query = createQuery(() => ({
    queryKey: migrationsKeys.row(scope, data.connection.id, data.migration.id),
    queryFn: ({ signal }: { signal: AbortSignal }) =>
      getMigration(browserClient(scope), data.connection.id, data.migration.id, signal),
    ...seedFromLoad(data.migration, data.loadedAt),
  }));
  const row = $derived(query.data ?? data.migration);

  const lease = connectionLease(() => ({
    workspaceId: data.workspaceId,
    connectionId: data.connection.id,
    rows: [row],
  }));

  const accessCtx = $derived({
    role: data.role,
    guest: data.access === "guest",
    impersonating: data.impersonating,
    connection: connectionAccess(live.current),
  });
  const locale = getLocale();
  const formatTime = (iso: string) => formatAbsolute(iso, undefined, locale) ?? iso;
  const ctx = $derived<RowContext>({
    apply: can("migration.apply", accessCtx),
    create: can("migration.create", accessCtx),
    revert: can("migration.revert", accessCtx),
    lease: lease.view,
    detail: true,
    formatTime,
  });
  const policy = $derived(data.policy.ok ? data.policy.data : null);
  const selfApprovalAllowed = $derived(
    (policy?.effective_policy ?? policy?.policy)?.self_approval_allowed ?? false
  );
  const shown = $derived(displayStatus(row));
  const actions = $derived(shown.known ? rowActions(row, ctx) : []);

  type Tab = "sql" | "conflicts" | "approval" | "history";
  // Conflicts shows while the row or its summary reports one (D16); a link to it otherwise opens SQL.
  const hasConflicts = $derived(row.has_conflict || row.conflicts_summary?.has_conflicts === true);
  const TABS = $derived([
    { id: "sql" as const, label: m.migrations_tab_sql },
    ...(hasConflicts ? [{ id: "conflicts" as const, label: m.migrations_tab_conflicts }] : []),
    // Approval shows once the server reports an approval status for the row (D19).
    ...(row.approval_status ? [{ id: "approval" as const, label: m.approval_tab }] : []),
    { id: "history" as const, label: m.migrations_tab_history },
  ] satisfies { id: Tab; label: () => string }[]);
  const tab = $derived<Tab>(
    TABS.find((item) => item.id === page.url.searchParams.get("tab"))?.id ?? "sql"
  );
  const hrefOf = (id: Tab) => (id === "sql" ? page.url.pathname : `${page.url.pathname}?tab=${id}`);

  const timelinePath = $derived(
    pathOf("/w/[workspaceId]/c/[connectionId]/migrations", {
      workspaceId: data.workspaceId,
      connectionId: data.connection.id,
    })
  );
  const detailPath = (id: string) =>
    pathOf("/w/[workspaceId]/c/[connectionId]/migrations/[migrationId]", {
      workspaceId: data.workspaceId,
      connectionId: data.connection.id,
      migrationId: id,
    });

  const host = usePanelHost();
  let applying = $state(false);
  function openApply() {
    if (!host) return;
    applying = true;
    host.open({
      id: `migration-apply:${row.id}`,
      title:
        row.execution_status === "failed"
          ? m.migrations_retry_title({ version: row.version })
          : m.migrations_apply_title({ version: row.version }),
      content: applyPanel,
      onClose: () => {
        if (host.current?.content !== applyPanel) applying = false;
      },
    });
  }

  // Resolve and Split (task 36). Each opens its panel for the row as the page holds it now.
  let resolving = $state<"resolve" | "split" | null>(null);

  // Roll back this row (Phase 6 task 72): the same slide-in panel as apply.
  let rollingBack = $state(false);
  function openRollback() {
    if (!host) return;
    rollingBack = true;
    host.open({
      id: `migration-rollback:${row.id}`,
      title: m.revert_rollback_title({ version: row.version }),
      content: rollbackPanel,
      onClose: () => {
        if (host.current?.content !== rollbackPanel) rollingBack = false;
      },
    });
  }
  const resolveAction = $derived(actions.find((action) => action.id === "resolve"));
  function openResolve(kind: "resolve" | "split") {
    if (!host) return;
    resolving = kind;
    const content = kind === "resolve" ? resolvePanel : splitPanel;
    host.open({
      id: `migration-${kind}:${row.id}`,
      title:
        kind === "resolve"
          ? m.migrations_resolve_title({ version: row.version })
          : m.migrations_split_title({ version: row.version }),
      content,
      onClose: () => {
        if (host.current?.content !== content) resolving = null;
      },
    });
  }

  /** A resolve or split changed the branch: the conflict reports and the list are read again. */
  function refreshConflicts() {
    for (const resource of ["conflicts", "conflict-diff", "list", "pending"]) {
      void queryClient.invalidateQueries({
        queryKey: migrationsKeys.connection(scope, data.connection.id).concat(resource),
      });
    }
  }

  function resolved(answer: Resolved) {
    host?.close();
    if (answer.kind === "row") {
      patchRow(queryClient, scope, data.connection.id, answer.row);
      refreshConflicts();
      toast.success(m.migrations_resolved({ version: answer.row.version }));
    } else {
      afterSplit(answer.result);
    }
  }

  function afterSplit(result: SplitMigrationResponse) {
    host?.close();
    refreshConflicts();
    void queryClient.invalidateQueries({
      queryKey: migrationsKeys.row(scope, data.connection.id, result.original_migration_id),
    });
    toast.success(
      result.idempotent_replay
        ? m.migrations_split_replayed()
        : m.migrations_split_done({ count: result.migrations.length })
    );
    // The original is superseded; its first part is where the work continues.
    const first = result.migrations[0];
    // eslint-disable-next-line svelte/no-navigation-without-resolve -- pathOf localises it
    if (first) void goto(detailPath(first.id));
  }

  // Export (task 39): the server's file, downloaded as it named it. One request at a time.
  let exporting = false;
  async function exportFile() {
    if (exporting) return;
    exporting = true;
    try {
      const file = await exportMigration(browserClient(scope), data.connection.id, row.id);
      downloadText(file.filename, file.content);
    } catch (error) {
      const refusal = migrationRefusal(error);
      toast.error(m.migrations_export_failed(), {
        description: refusal ? refusal.message || refusal.code : m.error_network(),
      });
    } finally {
      exporting = false;
    }
  }

  function settled(step: FlowStep, before: MigrationResponse) {
    if (step.kind === "applied") {
      for (const next of step.rows) patchRow(queryClient, scope, data.connection.id, next);
    } else if (step.kind === "registered") {
      void queryClient.invalidateQueries({
        queryKey: migrationsKeys.row(scope, data.connection.id, step.migrationId ?? before.id),
      });
    } else if (step.kind === "queued") {
      lease.claim(step.taskId);
    }
  }
</script>

{#snippet resolvePanel()}
  {#if resolving === "resolve"}
    <ResolvePanel
      workspaceId={data.workspaceId}
      connectionId={data.connection.id}
      {row}
      onresolved={resolved}
    />
  {/if}
{/snippet}

{#snippet splitPanel()}
  {#if resolving === "split" && row.statements}
    <SplitPanel
      workspaceId={data.workspaceId}
      connectionId={data.connection.id}
      row={{ ...row, statements: row.statements }}
      onsplit={afterSplit}
    />
  {/if}
{/snippet}

{#snippet rollbackPanel()}
  {#if rollingBack}
    <RollbackPanel
      workspaceId={data.workspaceId}
      connectionId={data.connection.id}
      {row}
      onsettled={settled}
      onclose={() => host?.close()}
    />
  {/if}
{/snippet}

{#snippet applyPanel()}
  {#if applying}
    <ApplyPanel
      workspaceId={data.workspaceId}
      connectionId={data.connection.id}
      {row}
      {ctx}
      firstPendingId={null}
      onsettled={settled}
      onclose={() => host?.close()}
    />
  {/if}
{/snippet}

<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- pathOf localises it -->
<a
  href={timelinePath}
  class="mb-3 inline-flex items-center gap-1 text-sm text-text-secondary hover:text-foreground"
  ><ArrowLeftIcon class="size-4" aria-hidden="true" />{m.migrations_back_to_timeline()}</a
>

<LeaseBanner view={lease.view} now={Date.now()} />

<header class="mb-4 rounded-lg border border-border bg-card p-4" data-testid="migration-header">
  <div class="flex flex-wrap items-center gap-2">
    {#if shown.known}
      <StatusBadge kind="migration" value={shown.status} />
    {:else if shown.label}
      <Badge variant="outline">{shown.label}</Badge>
    {:else}
      <!-- No label from the server: Unknown, never the raw value or "?" (D5, C43). -->
      <Unknown />
    {/if}
    <h2 class="min-w-0 text-lg font-semibold break-words">{row.label ?? row.version}</h2>
    <div class="ml-auto">
      <RowActions
        workspaceId={data.workspaceId}
        connectionId={data.connection.id}
        {row}
        {actions}
        onapply={openApply}
        onrollback={openRollback}
        onresolve={() => openResolve("resolve")}
        onsplit={() => openResolve("split")}
        onexport={() => void exportFile()}
        ondeleted={() => {
          // eslint-disable-next-line svelte/no-navigation-without-resolve -- pathOf localises it
          void goto(timelinePath, { replace: true });
        }}
      />
    </div>
  </div>
  <dl
    class="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm sm:grid-cols-[auto_1fr_auto_1fr]"
  >
    <dt class="text-text-secondary">{m.migrations_field_version()}</dt>
    <dd class="font-mono">{row.version}</dd>
    <dt class="text-text-secondary">{m.migrations_field_execution()}</dt>
    <dd data-testid="execution-status">{row.execution_status ?? m.migrations_field_unknown()}</dd>
    <dt class="text-text-secondary">{m.migrations_field_risk()}</dt>
    <dd><RiskBadge level={row.risk_level} reasons={row.risk_reasons} /></dd>
    {#if migrationReversibilityLabel(row.reversibility)}
      <dt class="text-text-secondary">{m.revert_reversibility_label()}</dt>
      <dd data-testid="reversibility">
        {migrationReversibilityLabel(row.reversibility)}
        {#if migrationRollbackBlocker(row)}
          <span class="text-text-secondary">— {migrationRollbackBlocker(row)}</span>
        {/if}
      </dd>
    {/if}
    <dt class="text-text-secondary">{m.migrations_scope_label()}</dt>
    <dd>{row.series_name ?? m.migrations_field_unknown()}</dd>
    <dt class="text-text-secondary">{m.migrations_origin_label()}</dt>
    <dd class="flex flex-wrap gap-1">
      {originLabel(originOf(row.generated_by))}
      {#if isExternal(row)}<Badge variant="outline">{m.migrations_external()}</Badge>{/if}
    </dd>
    <dt class="text-text-secondary">{m.migrations_field_created()}</dt>
    <dd>{formatTime(row.created_at)}</dd>
    {#if row.applied_at}
      <dt class="text-text-secondary">{m.migrations_field_applied()}</dt>
      <dd>{formatTime(row.applied_at)}</dd>
    {/if}
    {#if row.rolled_back_at}
      <dt class="text-text-secondary">{m.migrations_field_rolled_back()}</dt>
      <dd>{formatTime(row.rolled_back_at)}</dd>
    {/if}
    {#if row.superseded_by_migration_id}
      <dt class="text-text-secondary">{m.migrations_field_superseded_by()}</dt>
      <dd>
        <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- pathOf localises it -->
        <a class="underline" href={detailPath(row.superseded_by_migration_id)}
          >{m.migrations_field_open_migration()}</a
        >
      </dd>
    {/if}
  </dl>
  {#if row.error}
    <p
      class="mt-3 rounded border border-error-border bg-error-subtle px-2 py-1 font-mono text-xs break-words text-foreground"
    >
      {row.error}
    </p>
  {/if}
</header>

<nav aria-label={m.migrations_detail_tabs()} class="mb-4 overflow-x-auto border-b border-border">
  <ul class="flex gap-4 whitespace-nowrap">
    {#each TABS as item (item.id)}
      <li>
        <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- the current page, query only -->
        <a
          href={hrefOf(item.id)}
          aria-current={tab === item.id ? "page" : undefined}
          data-sveltekit-replacestate
          data-sveltekit-noscroll
          class="-mb-px inline-block border-b-2 border-transparent px-1 pb-2 text-sm text-text-secondary hover:text-foreground aria-[current=page]:border-primary aria-[current=page]:text-foreground"
          >{item.label()}</a
        >
      </li>
    {/each}
  </ul>
</nav>

{#if tab === "sql"}
  <section class="grid gap-4" data-testid="sql-tab">
    <div>
      <h3 class="mb-2 text-sm font-medium">{m.migrations_up_sql()}</h3>
      <CodeView code={row.up_sql} label={m.migrations_up_sql()} />
    </div>
    <div>
      <h3 class="mb-2 text-sm font-medium">{m.migrations_down_sql()}</h3>
      {#if row.down_sql}
        <CodeView code={row.down_sql} label={m.migrations_down_sql()} />
      {:else}
        <p class="text-sm text-text-secondary" data-testid="no-down-sql">
          {m.migrations_no_down_sql()}
        </p>
      {/if}
    </div>
  </section>
{:else if tab === "conflicts"}
  <ConflictsTab
    workspaceId={data.workspaceId}
    connectionId={data.connection.id}
    {row}
    resolve={resolveAction
      ? {
          enabled: resolveAction.enabled,
          reasons: resolveAction.reasons.map((reason) => reason.label),
          open: () => openResolve("resolve"),
        }
      : undefined}
  />
{:else if tab === "approval"}
  <ApprovalTab
    workspaceId={data.workspaceId}
    connectionId={data.connection.id}
    migrationId={row.id}
    userId={data.user?.id ?? null}
    editor={can("migration.comment", accessCtx).allowed}
    admin={can("migration.manage", accessCtx).allowed}
    {selfApprovalAllowed}
  />
{:else}
  <HistoryTab
    workspaceId={data.workspaceId}
    connectionId={data.connection.id}
    migrationId={row.id}
  />
{/if}
