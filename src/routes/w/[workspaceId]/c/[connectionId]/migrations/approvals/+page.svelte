<script lang="ts">
  import ClipboardCheckIcon from "@lucide/svelte/icons/clipboard-check";
  import { createQuery } from "@tanstack/svelte-query";
  import { goto } from "$app/navigation";
  import { page } from "$app/state";
  import { browserClient, listApprovalRequests, workspace } from "#lib/api/index.ts";
  import RiskBadge from "#lib/components/badges/RiskBadge.svelte";
  import { riskEntry } from "#lib/components/badges/risk.ts";
  import { TONE_CLASS } from "#lib/components/badges/tone.ts";
  import EmptyState from "#lib/components/states/EmptyState.svelte";
  import ErrorState from "#lib/components/states/ErrorState.svelte";
  import { Badge } from "#lib/components/ui/badge/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { Label } from "#lib/components/ui/label/index.ts";
  import * as Select from "#lib/components/ui/select/index.ts";
  import { Skeleton } from "#lib/components/ui/skeleton/index.ts";
  import { formatAbsolute } from "#lib/domain/format/time.ts";
  import {
    APPROVALS_PAGE,
    REQUEST_STATUSES,
    approvalListSearch,
    approvalView,
    type ApprovalListParams,
  } from "#lib/domain/migrations/approvals.ts";
  import { RISK_LEVELS } from "#lib/domain/migrations/vocab.ts";
  import { presentError } from "#lib/features/errors/present.ts";
  import { migrationsKeys } from "#lib/features/migrations/keys.ts";
  import { seedFromLoad } from "#lib/features/query/seed.ts";
  import { pathOf } from "#lib/features/shell/routes.ts";
  import { getLocale } from "#paraglide/runtime.js";
  import { m } from "#paraglide/messages.js";
  import type { PageProps } from "./$types";

  // The Approvals tab (Phase 6 task 42, D19): this connection's approval requests, Pending by
  // default, filtered and sorted by the server and paged by its `total`. The filters are the URL,
  // so a filter change is a navigation the `load` answers; `migration_approval_*` frames refetch
  // the `approvals` key (task 47).

  let { data }: PageProps = $props();

  const id = $props.id();
  const scope = $derived(workspace(data.workspaceId));
  const query = createQuery(() => ({
    queryKey: migrationsKeys.approvals(scope, data.connection.id, data.filters),
    queryFn: ({ signal }: { signal: AbortSignal }) =>
      listApprovalRequests(browserClient(scope), data.connection.id, data.filters, signal),
    ...(data.first.ok ? seedFromLoad(data.first.data, data.loadedAt) : {}),
  }));
  const locale = getLocale();
  const when = (iso: string) => formatAbsolute(iso, undefined, locale) ?? iso;

  function update(change: Partial<ApprovalListParams>) {
    const next = { ...data.list, offset: 0, ...change };
    const target = `${page.url.pathname}${approvalListSearch(next)}`;
    // eslint-disable-next-line svelte/no-navigation-without-resolve -- the current page, query only
    void goto(target, { replace: true, reset: false });
  }

  const detailPath = (migrationId: string) =>
    `${pathOf("/w/[workspaceId]/c/[connectionId]/migrations/[migrationId]", {
      workspaceId: data.workspaceId,
      connectionId: data.connection.id,
      migrationId,
    })}?tab=approval`;

  const result = $derived(query.data);
  const from = $derived(result && result.items.length > 0 ? result.offset + 1 : 0);
  const to = $derived(result ? result.offset + result.items.length : 0);
</script>

<svelte:head><title>{m.approvals_title()}</title></svelte:head>

<h2 class="mb-3 text-lg font-semibold">{m.approvals_title()}</h2>

<div class="mb-4 flex flex-wrap items-end gap-3" data-testid="approvals-filters">
  <div class="flex flex-col gap-1">
    <Label for={`${id}-status`} class="text-xs">{m.approvals_status()}</Label>
    <Select.Root
      type="single"
      value={data.list.status ?? "all"}
      onValueChange={(value) => {
        update({
          status: value === "all" ? null : (value as ApprovalListParams["status"]),
        });
      }}
    >
      <Select.Trigger id={`${id}-status`} class="w-44">
        {data.list.status ? approvalView(data.list.status).label : m.approvals_status_all()}
      </Select.Trigger>
      <Select.Content>
        <Select.Item value="all" label={m.approvals_status_all()} />
        {#each REQUEST_STATUSES as value (value)}
          <Select.Item {value} label={approvalView(value).label} />
        {/each}
      </Select.Content>
    </Select.Root>
  </div>
  <div class="flex flex-col gap-1">
    <Label for={`${id}-risk`} class="text-xs">{m.approvals_risk()}</Label>
    <Select.Root
      type="single"
      value={data.list.risk ?? "all"}
      onValueChange={(value) =>
        update({ risk: (value === "all" ? null : value) as ApprovalListParams["risk"] })}
    >
      <Select.Trigger id={`${id}-risk`} class="w-44">
        {data.list.risk ? riskEntry(data.list.risk).entry.label() : m.approvals_risk_all()}
      </Select.Trigger>
      <Select.Content>
        <Select.Item value="all" label={m.approvals_risk_all()} />
        {#each RISK_LEVELS as value (value)}
          <Select.Item {value} label={riskEntry(value).entry.label()} />
        {/each}
      </Select.Content>
    </Select.Root>
  </div>
  <div class="flex flex-col gap-1">
    <Label for={`${id}-expiring`} class="text-xs">{m.approvals_expiring()}</Label>
    <Select.Root
      type="single"
      value={data.list.expiring ?? "any"}
      onValueChange={(value) =>
        update({ expiring: (value === "any" ? null : value) as ApprovalListParams["expiring"] })}
    >
      <Select.Trigger id={`${id}-expiring`} class="w-40">
        {data.list.expiring === "day"
          ? m.approvals_expiring_day()
          : data.list.expiring === "week"
            ? m.approvals_expiring_week()
            : m.approvals_expiring_any()}
      </Select.Trigger>
      <Select.Content>
        <Select.Item value="any" label={m.approvals_expiring_any()} />
        <Select.Item value="day" label={m.approvals_expiring_day()} />
        <Select.Item value="week" label={m.approvals_expiring_week()} />
      </Select.Content>
    </Select.Root>
  </div>
  <div class="flex flex-col gap-1">
    <Label for={`${id}-sort`} class="text-xs">{m.approvals_sort()}</Label>
    <Select.Root
      type="single"
      value={data.list.sort}
      onValueChange={(value) => update({ sort: value as ApprovalListParams["sort"] })}
    >
      <Select.Trigger id={`${id}-sort`} class="w-40">
        {data.list.sort === "expiring" ? m.approvals_sort_expiring() : m.approvals_sort_newest()}
      </Select.Trigger>
      <Select.Content>
        <Select.Item value="newest" label={m.approvals_sort_newest()} />
        <Select.Item value="expiring" label={m.approvals_sort_expiring()} />
      </Select.Content>
    </Select.Root>
  </div>
</div>

{#if query.status === "pending"}
  <div class="grid gap-2" aria-busy="true">
    {#each [0, 1, 2] as i (i)}<Skeleton class="h-16 w-full" />{/each}
  </div>
{:else if query.status === "error"}
  <ErrorState
    error={presentError(query.error, {}, { operation: "read" })}
    onRetry={() => void query.refetch()}
  />
{:else if result && result.items.length === 0}
  <EmptyState
    icon={ClipboardCheckIcon}
    title={m.approvals_empty()}
    description={m.approvals_empty_hint()}
  />
{:else if result}
  <ul class="grid gap-2" data-testid="approvals-list">
    {#each result.items as item (item.id)}
      {@const view = approvalView(item.status)}
      <li class="rounded-lg border border-border bg-card p-3" data-testid="approval-row">
        <div class="flex flex-wrap items-center gap-2">
          <Badge variant="outline" class={TONE_CLASS[view.tone]}>{view.label}</Badge>
          <RiskBadge level={item.risk_level} />
          <span class="text-sm"
            >{m.approval_progress({
              received: String(item.received_approvals),
              required: String(item.required_approvals),
            })}</span
          >
          <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- pathOf localises it -->
          <a class="ml-auto text-sm underline" href={detailPath(item.migration_id)}
            >{m.approvals_open()}</a
          >
        </div>
        <p class="mt-1 text-sm break-words">{item.reason}</p>
        <p class="mt-1 flex flex-wrap gap-x-3 text-xs text-text-secondary">
          <time datetime={item.created_at}>{when(item.created_at)}</time>
          {#if item.expires_at}
            <span>{m.approval_expires({ when: when(item.expires_at) })}</span>
          {/if}
        </p>
      </li>
    {/each}
  </ul>
  {#if result.total > APPROVALS_PAGE}
    <nav class="mt-3 flex items-center justify-between gap-2" aria-label={m.approvals_title()}>
      <span class="text-sm text-text-secondary" aria-live="polite"
        >{m.approvals_page({
          from: String(from),
          to: String(to),
          total: String(result.total),
        })}</span
      >
      <div class="flex gap-2">
        <Button
          variant="outline"
          disabled={result.offset === 0}
          onclick={() => update({ offset: Math.max(0, result.offset - APPROVALS_PAGE) })}
          >{m.approvals_previous()}</Button
        >
        <Button
          variant="outline"
          disabled={to >= result.total}
          onclick={() => update({ offset: result.offset + APPROVALS_PAGE })}
          >{m.approvals_next()}</Button
        >
      </div>
    </nav>
  {/if}
{/if}
