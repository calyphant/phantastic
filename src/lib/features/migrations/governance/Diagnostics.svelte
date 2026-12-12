<script lang="ts">
  import { createQuery } from "@tanstack/svelte-query";
  import { browserClient, getDiagnostics, workspace } from "#lib/api/index.ts";
  import { TONE_CLASS } from "#lib/components/badges/tone.ts";
  import EmptyState from "#lib/components/states/EmptyState.svelte";
  import ErrorState from "#lib/components/states/ErrorState.svelte";
  import { Skeleton } from "#lib/components/ui/skeleton/index.ts";
  import { formatAbsolute } from "#lib/domain/format/time.ts";
  import { DIAGNOSTIC_CHECKS, findingDetails } from "#lib/domain/migrations/diagnostics.ts";
  import { presentError } from "#lib/features/errors/present.ts";
  import { migrationsKeys } from "#lib/features/migrations/keys.ts";
  import { cn } from "#lib/utils.ts";
  import { m } from "#paraglide/messages.js";
  import { getLocale } from "#paraglide/runtime.js";

  // Rollout diagnostics (Phase 6 task 55, admin): the report's status and total, then each of
  // the twelve checks in contract order, each finding listed by its id and the fields that say
  // what it is about, then backfill safety. A check with no findings still shows, at zero.

  let { workspaceId, connectionId }: { workspaceId: string; connectionId: string } = $props();

  const scope = $derived(workspace(workspaceId));
  const locale = $derived(getLocale());
  const query = createQuery(() => ({
    queryKey: migrationsKeys.diagnostics(scope, connectionId),
    queryFn: ({ signal }: { signal: AbortSignal }) =>
      getDiagnostics(browserClient(scope), connectionId, signal),
  }));
  const report = $derived(query.data ?? null);
  const yes = (flag: boolean) => (flag ? m.conn_yes() : m.conn_no());
</script>

<div class="grid gap-4" data-testid="diagnostics">
  {#if query.status === "pending"}
    <div class="grid gap-2" aria-busy="true">
      {#each [0, 1] as i (i)}<Skeleton class="h-24 w-full" />{/each}
    </div>
  {:else if query.status === "error"}
    <ErrorState
      error={presentError(query.error, {}, { operation: "read" })}
      onRetry={() => void query.refetch()}
    />
  {:else if !report}
    <EmptyState title={m.governance_diagnostics_empty()} />
  {:else}
    <div class="flex flex-wrap items-center gap-3">
      <span
        class={cn(
          "rounded-full border px-2.5 py-0.5 text-xs font-medium",
          TONE_CLASS[report.status === "pass" ? "success" : "warning"]
        )}
        data-testid="diagnostics-status"
      >
        {report.status === "pass"
          ? m.governance_diagnostics_status_pass()
          : m.governance_diagnostics_status_warning()}
      </span>
      <span class="text-sm" data-testid="diagnostics-total">
        {m.governance_diagnostics_findings({ count: report.total_findings })}
      </span>
      <span class="text-sm text-text-secondary">
        {m.governance_diagnostics_generated({
          when: formatAbsolute(report.generated_at, undefined, locale) ?? "",
        })}
      </span>
    </div>

    <div class="grid gap-3">
      {#each DIAGNOSTIC_CHECKS as check (check.key)}
        {@const bucket = report.checks[check.key]}
        <section
          class="rounded-lg border border-border bg-card p-4"
          aria-labelledby="diag-{check.key}"
          data-testid="diagnostics-check-{check.key}"
        >
          <h3 id="diag-{check.key}" class="flex flex-wrap items-baseline gap-2 font-medium">
            {check.label()}
            <span class="text-sm font-normal text-text-secondary">{bucket.count}</span>
          </h3>
          {#if bucket.items.length > 0}
            <ol class="mt-2 grid gap-2">
              {#each bucket.items as item, i (i)}
                <li
                  class="rounded-md border border-border p-3 text-sm"
                  data-testid="diagnostics-finding"
                >
                  <dl class="grid gap-1">
                    {#each findingDetails(item as Record<string, unknown>, locale) as detail (detail.key)}
                      <div class="flex gap-2">
                        <dt class="shrink-0 text-text-secondary">{detail.label}</dt>
                        <dd class="min-w-0 break-all {detail.mono ? 'font-mono text-[13px]' : ''}">
                          {#if detail.datetime}
                            <time datetime={detail.datetime}>{detail.value}</time>
                          {:else}{detail.value}{/if}
                        </dd>
                      </div>
                    {/each}
                  </dl>
                </li>
              {/each}
            </ol>
          {/if}
        </section>
      {/each}
    </div>

    <section
      class="rounded-lg border border-border bg-card p-4"
      aria-labelledby="diag-backfill"
      data-testid="diagnostics-backfill"
    >
      <h3 id="diag-backfill" class="font-medium">{m.governance_diagnostics_backfill()}</h3>
      <dl class="mt-2 grid gap-1 text-sm">
        <div class="flex gap-2">
          <dt class="text-text-secondary">{m.governance_diag_backfill_series()}</dt>
          <dd>{yes(report.backfill_safety.migration_series_backfill_required)}</dd>
        </div>
        <div class="flex gap-2">
          <dt class="text-text-secondary">{m.governance_diag_backfill_approval()}</dt>
          <dd>{yes(report.backfill_safety.approval_backfill_required)}</dd>
        </div>
        <div class="flex gap-2">
          <dt class="text-text-secondary">{m.governance_diag_backfill_event()}</dt>
          <dd>{yes(report.backfill_safety.event_backfill_required)}</dd>
        </div>
        <div class="flex gap-2">
          <dt class="text-text-secondary">{m.governance_diag_backfill_boundary()}</dt>
          <dd>{report.backfill_safety.deployment_lifecycle_boundary}</dd>
        </div>
      </dl>
    </section>
  {/if}
</div>
