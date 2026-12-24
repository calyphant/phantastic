<script lang="ts">
  import { createInfiniteQuery } from "@tanstack/svelte-query";
  import {
    browserClient,
    listForceAudits,
    workspace,
    type ForceApplyAuditResponse,
    type ForceAuditFilters,
    type MigrationRiskLevel,
  } from "#lib/api/index.ts";
  import RiskBadge from "#lib/components/badges/RiskBadge.svelte";
  import { riskEntry } from "#lib/components/badges/risk.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import EmptyState from "#lib/components/states/EmptyState.svelte";
  import ErrorState from "#lib/components/states/ErrorState.svelte";
  import * as Select from "#lib/components/ui/select/index.ts";
  import { Skeleton } from "#lib/components/ui/skeleton/index.ts";
  import { formatAbsolute } from "#lib/domain/format/time.ts";
  import { approvalView } from "#lib/domain/migrations/approvals.ts";
  import { RISK_LEVELS } from "#lib/domain/migrations/vocab.ts";
  import { presentError } from "#lib/features/errors/present.ts";
  import { migrationsKeys } from "#lib/features/migrations/keys.ts";
  import { pageExists, pathOf, type RouteId } from "#lib/features/shell/routes.ts";
  import { m } from "#paraglide/messages.js";
  import { getLocale } from "#paraglide/runtime.js";
  import RetentionDialog from "./RetentionDialog.svelte";

  // The force-apply log (Phase 6 task 55, admin): every forced apply, newest first, paged by the
  // server's `total`, with a risk filter. Each audit shows its reason, actor, risk and both
  // snapshots; a snapshot the server did not record says so instead of guessing. Retention is
  // set per audit (task 79's home is the audit, not a workspace setting).

  let { workspaceId, connectionId }: { workspaceId: string; connectionId: string } = $props();

  const scope = $derived(workspace(workspaceId));
  const locale = $derived(getLocale());
  const LIMIT = 50;
  let riskValue = $state<MigrationRiskLevel | "">("");
  const risk = $derived(riskValue === "" ? null : riskValue);
  let retaining = $state<ForceApplyAuditResponse | null>(null);
  const DETAIL: RouteId = "/w/[workspaceId]/c/[connectionId]/migrations/[migrationId]";

  const filters = $derived<ForceAuditFilters>({
    sort_by: "created_at",
    ...(risk ? { risk_level: risk } : {}),
    limit: LIMIT,
    offset: 0,
  });
  const query = createInfiniteQuery(() => ({
    queryKey: migrationsKeys.forceAudits(scope, connectionId, filters),
    queryFn: ({ pageParam, signal }: { pageParam: number; signal: AbortSignal }) =>
      listForceAudits(
        browserClient(scope),
        connectionId,
        { ...filters, offset: pageParam },
        signal
      ),
    initialPageParam: 0,
    getNextPageParam: (lastPage) =>
      lastPage.offset + lastPage.items.length < lastPage.total
        ? lastPage.offset + lastPage.items.length
        : undefined,
  }));
  const audits = $derived(query.data?.pages.flatMap((page) => page.items) ?? []);
  const total = $derived(query.data?.pages[0]?.total ?? 0);
  const riskLabel = (level: string | null) =>
    level === null ? m.governance_windows_all_risks() : riskEntry(level).entry.label();
</script>

<div class="grid gap-4" data-testid="force-log">
  <div class="flex flex-wrap items-center gap-2">
    <label for="force-risk" class="text-sm text-text-secondary"
      >{m.governance_force_risk_filter()}</label
    >
    <Select.Root type="single" bind:value={riskValue}>
      <Select.Trigger id="force-risk" class="w-48" data-testid="force-risk-filter">
        {risk ? riskLabel(risk) : m.governance_force_all_risks()}
      </Select.Trigger>
      <Select.Content>
        <Select.Item value="" label={m.governance_force_all_risks()}
          >{m.governance_force_all_risks()}</Select.Item
        >
        {#each RISK_LEVELS as level (level)}
          <Select.Item value={level} label={riskEntry(level).entry.label()}
            >{riskEntry(level).entry.label()}</Select.Item
          >
        {/each}
      </Select.Content>
    </Select.Root>
  </div>

  {#if query.status === "pending"}
    <div class="grid gap-2" aria-busy="true">
      {#each [0, 1] as i (i)}<Skeleton class="h-24 w-full" />{/each}
    </div>
  {:else if query.status === "error"}
    <ErrorState
      error={presentError(query.error, {}, { operation: "read" })}
      onRetry={() => void query.refetch()}
    />
  {:else if audits.length === 0}
    <EmptyState title={m.governance_force_empty_list()} />
  {:else}
    <ol class="grid gap-3">
      {#each audits as audit (audit.id)}
        <li class="rounded-lg border border-border bg-card p-4" data-testid="force-audit">
          <div class="flex flex-wrap items-baseline gap-2">
            <p class="font-medium">{audit.reason}</p>
            {#if audit.risk_level}<RiskBadge level={audit.risk_level} />{/if}
            <span class="text-xs text-text-secondary">
              <time datetime={audit.created_at}
                >{formatAbsolute(audit.created_at, undefined, locale)}</time
              >
            </span>
          </div>
          <dl class="mt-2 grid gap-1 text-sm">
            <div class="flex gap-2">
              <dt class="text-text-secondary">{m.governance_force_actor()}</dt>
              <dd>{audit.forced_by ?? m.governance_force_not_recorded()}</dd>
            </div>
            <div class="flex gap-2">
              <dt class="text-text-secondary">{m.governance_force_migration()}</dt>
              <dd>
                {#if pageExists(DETAIL)}
                  <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- pathOf localises it -->
                  <a
                    href={pathOf(DETAIL, {
                      workspaceId,
                      connectionId,
                      migrationId: audit.migration_id,
                    })}
                    class="text-primary underline-offset-2 hover:underline">{audit.migration_id}</a
                  >
                {:else}{audit.migration_id}{/if}
              </dd>
            </div>
            <div class="flex gap-2">
              <dt class="text-text-secondary">{m.governance_force_conflict()}</dt>
              <dd>
                {#if audit.conflict_snapshot}
                  {audit.conflict_snapshot.summary}
                {:else}{m.governance_force_not_recorded()}{/if}
              </dd>
            </div>
            <div class="flex gap-2">
              <dt class="text-text-secondary">{m.governance_force_approval()}</dt>
              <dd>
                {#if audit.approval_snapshot}
                  {m.governance_force_approval_state({
                    status: approvalView(audit.approval_snapshot.status).label,
                    received: audit.approval_snapshot.received_approvals,
                    required: audit.approval_snapshot.required_approvals,
                  })}
                {:else}{m.governance_force_not_recorded()}{/if}
              </dd>
            </div>
            {#if audit.backup_id}
              <div class="flex gap-2">
                <dt class="text-text-secondary">{m.governance_force_backup()}</dt>
                <dd>{audit.backup_id}</dd>
              </div>
            {/if}
          </dl>
          <div class="mt-3">
            <Button
              variant="outline"
              size="sm"
              onclick={() => (retaining = audit)}
              data-testid="force-retention-{audit.id}"
            >
              {m.governance_force_retention()}
            </Button>
          </div>
        </li>
      {/each}
    </ol>
    <p class="text-sm text-text-secondary" data-testid="force-showing">
      {m.governance_force_showing({ shown: audits.length, total })}
    </p>
    {#if query.hasNextPage}
      <div class="flex justify-center">
        <Button
          variant="outline"
          disabled={query.isFetchingNextPage}
          onclick={() => void query.fetchNextPage()}
          data-testid="force-load-more"
        >
          {query.isFetchingNextPage ? m.migrations_loading_more() : m.governance_force_load_more()}
        </Button>
      </div>
    {/if}
  {/if}
</div>

{#if retaining}
  <RetentionDialog
    {workspaceId}
    {connectionId}
    target={{ kind: "force-audit", audit: retaining }}
    open={retaining !== null}
    onOpenChange={(next) => {
      if (!next) retaining = null;
    }}
  />
{/if}
