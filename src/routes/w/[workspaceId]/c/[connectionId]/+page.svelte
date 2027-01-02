<script lang="ts">
  import { createQuery } from "@tanstack/svelte-query";
  import ArchiveIcon from "@lucide/svelte/icons/archive";
  import ActivityIcon from "@lucide/svelte/icons/activity";
  import PuzzleIcon from "@lucide/svelte/icons/puzzle";
  import {
    browserClient,
    classifyMonitoringFailure,
    getMonitoringOverview,
    listBackups,
    workspace,
  } from "#lib/api/index.ts";
  import StatusBadge from "#lib/components/badges/StatusBadge.svelte";
  import { TONE_CLASS } from "#lib/components/badges/tone.ts";
  import PageHeader from "#lib/components/page/PageHeader.svelte";
  import ErrorState from "#lib/components/states/ErrorState.svelte";
  import Unknown from "#lib/components/states/Unknown.svelte";
  import { Badge } from "#lib/components/ui/badge/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { Skeleton } from "#lib/components/ui/skeleton/index.ts";
  import * as Tooltip from "#lib/components/ui/tooltip/index.ts";
  import { presentError } from "#lib/features/errors/present.ts";
  import {
    can,
    connectionAccess,
    readOnlyMessage,
    type AccessContext,
  } from "#lib/domain/access/can.ts";
  import { formatBytes } from "#lib/domain/format/quantity.ts";
  import { formatAbsolute, formatRelative } from "#lib/domain/format/time.ts";
  import { backupKeys } from "#lib/features/backups/keys.ts";
  import { createNow } from "#lib/features/clock/now.svelte.ts";
  import Fingerprint from "#lib/features/connections/Fingerprint.svelte";
  import {
    keepAliveStateOf,
    keepAliveText,
    providerLabel,
    sslModeLabel,
    tlsModeOf,
  } from "#lib/features/connections/labels.ts";
  import BaselinePanel from "#lib/features/connections/overview/BaselinePanel.svelte";
  import { useConnection } from "#lib/features/connections/overview/queries.svelte.ts";
  import DriftBanner from "#lib/features/migrations/governance/DriftBanner.svelte";
  import LeaseBanner from "#lib/features/migrations/LeaseBanner.svelte";
  import { connectionLease } from "#lib/features/migrations/lease.svelte.ts";
  import { monitoringKeys } from "#lib/features/monitoring/keys.ts";
  import RefreshButton from "#lib/features/connections/overview/RefreshButton.svelte";
  import SslAdvisoryBanner from "#lib/features/connections/SslAdvisoryBanner.svelte";
  import WakeButton from "#lib/features/connections/WakeButton.svelte";
  import { invalidateAll } from "$app/navigation";
  import { cn } from "#lib/utils.ts";
  import { m } from "#paraglide/messages.js";
  import { getLocale } from "#paraglide/runtime.js";
  import type { PageProps } from "./$types";

  // The connection overview (task 25, D20): what Phase 3 owns. Every part reads the one detail
  // query (D17), so a socket refetch, a ping, a refresh or a retry updates all of it at once.

  let { data }: PageProps = $props();

  const live = useConnection(() => ({
    workspaceId: data.workspaceId,
    connection: data.connection,
    loadedAt: data.connectionLoadedAt,
  }));
  const connection = $derived(live.current);
  // The apply lease (Phase 6 task 81, D8): the overview holds no migration rows, so the lease
  // reads apply-status alone, on load, on focus and after reconnect, and shows while it is held.
  const lease = connectionLease(() => ({
    workspaceId: data.workspaceId,
    connectionId: connection.id,
    rows: [],
  }));
  const access = $derived(connectionAccess(connection));
  const ctx = $derived<AccessContext>({
    role: data.role,
    guest: data.access === "guest",
    connection: access,
  });
  const allowed = (action: Parameters<typeof can>[0]) => can(action, ctx).allowed;
  const createAccess = $derived(can("migration.create", ctx));
  const scope = $derived(workspace(data.workspaceId));

  const monitoringOverview = createQuery(() => ({
    queryKey: monitoringKeys.metric(scope, connection.id, "overview"),
    queryFn: ({ signal }) => getMonitoringOverview(browserClient(scope), connection.id, signal),
    enabled: allowed("monitoring.read"),
    retry: false,
  }));

  const recentBackups = createQuery(() => ({
    queryKey: backupKeys.recent(scope, connection.id, 3),
    queryFn: ({ signal }) =>
      listBackups(browserClient(scope), connection.id, { limit: 3, offset: 0 }, signal),
    enabled: allowed("backups.read"),
    retry: false,
  }));

  const caps = $derived(connection.capabilities);
  const privileges = $derived(caps?.privileges ?? null);
  const mode = $derived(tlsModeOf(connection));
  const provider = $derived(providerLabel(connection.cloud_provider));
  const sleepy = $derived(connection.status === "sleeping" || connection.status === "unreachable");
  const locale = $derived(getLocale());
  const now = createNow();
  const lastConnected = $derived(formatRelative(connection.last_connected_at, now.current, locale));
  /** The last Wake up answer, kept past the button, which goes once the database is awake. */
  let woke = $state<string | null>(null);
  const yes = (flag: boolean) => (flag ? m.conn_yes() : m.conn_no());
</script>

<PageHeader title={connection.name} lead={m.conn_overview_lead()}>
  {#snippet actions()}
    <div class="flex flex-wrap items-start gap-2">
      {#if sleepy && allowed("connections.ping")}
        <WakeButton
          workspaceId={data.workspaceId}
          connectionId={connection.id}
          onresult={(text) => (woke = text)}
        />
      {/if}
      {#if woke}
        <p role="status" class="text-xs text-text-secondary" data-testid="wake-result">{woke}</p>
      {/if}
      {#if allowed("connections.refresh")}
        <RefreshButton workspaceId={data.workspaceId} connectionId={connection.id} />
      {/if}
    </div>
  {/snippet}
</PageHeader>

<div class="flex flex-col gap-4">
  <LeaseBanner view={lease.view} now={now.current} />

  <DriftBanner
    workspaceId={data.workspaceId}
    connectionId={connection.id}
    drift={data.policy.ok ? data.policy.data.drift : null}
    access={createAccess}
    onAdopted={() => void invalidateAll()}
  />

  <BaselinePanel {connection} canRetry={allowed("connections.baseline")} />

  <div class="grid grid-cols-1 gap-4 lg:grid-cols-2">
    <section
      class="flex flex-col gap-3 rounded-xl border bg-surface p-4"
      aria-labelledby="status-title"
      data-testid="status-card"
    >
      <h2 id="status-title" class="font-medium">{m.conn_status_title()}</h2>
      <div class="flex flex-wrap gap-2">
        <StatusBadge kind="connection" value={connection.status} />
        <StatusBadge kind="baseline" value={connection.lifecycle_state} />
      </div>
      <!-- Why the last ping, refresh or keep-alive check failed; kept apart from the baseline's
           own error, which BaselinePanel shows (connections.md, connectivity_error). -->
      {#if connection.connectivity_error}
        <p class="text-sm text-destructive" data-testid="connectivity-error">
          {m.conn_connectivity_error({ reason: connection.connectivity_error })}
        </p>
      {/if}
      <dl class="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
        <dt class="text-text-secondary">{m.conn_last_connected()}</dt>
        <dd>
          {#if lastConnected}
            <Tooltip.Hint text={formatAbsolute(connection.last_connected_at, undefined, locale)}>
              <time datetime={connection.last_connected_at}>{lastConnected}</time>
            </Tooltip.Hint>
          {:else}<Unknown />{/if}
        </dd>
        <dt class="text-text-secondary">{m.conn_provider()}</dt>
        <dd>
          {#if provider}{provider}{:else}<Unknown />{/if}
        </dd>
        <dt class="text-text-secondary">{m.conn_version()}</dt>
        <dd data-testid="pg-version">
          {#if connection.pg_version}{connection.pg_version}{:else}<Unknown />{/if}
        </dd>
        <dt class="text-text-secondary">{m.conn_card_endpoint()}</dt>
        <dd class="min-w-0 truncate font-mono text-xs leading-5">
          {#if connection.host}{connection.host}{:else}<Unknown
            />{/if}{#if connection.port !== null}:{connection.port}{/if}{#if connection.database}/{connection.database}{/if}
        </dd>
        <dt class="text-text-secondary">{m.conn_default_schema()}</dt>
        <dd class="font-mono text-xs leading-5">{connection.default_schema}</dd>
        <dt class="text-text-secondary">{m.conn_keep_alive()}</dt>
        <dd data-testid="keep-alive-state">
          {keepAliveText(keepAliveStateOf(connection, data.canKeepAlive))}
        </dd>
      </dl>
      {#if caps?.pg_version_supported === false}
        <p class={cn("rounded-lg border p-2 text-sm", TONE_CLASS.danger)}>
          {m.conn_version_unsupported()}
        </p>
      {/if}
      {#if caps?.pg_version_warning}
        <p class={cn("rounded-lg border p-2 text-sm", TONE_CLASS.warning)}>
          {caps.pg_version_warning}
        </p>
      {/if}
    </section>

    <section
      class="flex flex-col gap-3 rounded-xl border bg-surface p-4"
      aria-labelledby="priv-title"
      data-testid="privileges-card"
    >
      <h2 id="priv-title" class="font-medium">{m.conn_privileges_title()}</h2>
      {#if privileges}
        <dl class="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
          <dt class="text-text-secondary">{m.conn_role()}</dt>
          <dd class="font-mono text-xs leading-5">{privileges.current_role}</dd>
          <dt class="text-text-secondary">{m.conn_priv_write()}</dt>
          <dd data-testid="priv-write">
            {#if access.write === "unknown"}<Unknown />{:else}{yes(access.write === "yes")}{/if}
          </dd>
          <dt class="text-text-secondary">{m.conn_priv_ddl()}</dt>
          <dd data-testid="priv-ddl">
            {#if access.ddl === null}<Unknown />{:else}{yes(access.ddl)}{/if}
          </dd>
          <dt class="text-text-secondary">{m.conn_priv_schema()}</dt>
          <dd>{yes(privileges.can_create_schema)}</dd>
          <dt class="text-text-secondary">{m.conn_priv_extensions()}</dt>
          <dd data-testid="priv-extensions">
            {#if privileges.can_manage_extensions === null}<Unknown />{:else}{yes(
                privileges.can_manage_extensions
              )}{/if}
          </dd>
          <dt class="text-text-secondary">{m.conn_priv_stats()}</dt>
          <dd>{yes(privileges.can_read_stats)}</dd>
        </dl>
        {#if access.write === "no"}
          <p class={cn("rounded-lg border p-2 text-sm", TONE_CLASS.warning)}>
            {readOnlyMessage(access.reason)}
          </p>
        {/if}
        {#if privileges.privilege_warnings.length > 0}
          <ul class="list-disc ps-5 text-sm text-text-secondary">
            {#each privileges.privilege_warnings as warning, i (i)}<li>{warning}</li>{/each}
          </ul>
        {/if}
      {:else}
        <p class={cn("rounded-lg border p-2 text-sm", TONE_CLASS.warning)}>
          {m.conn_privileges_unknown()}
        </p>
      {/if}
    </section>

    <section
      class="flex flex-col gap-3 rounded-xl border bg-surface p-4"
      aria-labelledby="tls-title"
      data-testid="tls-card"
    >
      <h2 id="tls-title" class="font-medium">{m.conn_tls_title()}</h2>
      <dl class="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
        <dt class="text-text-secondary">{m.conn_tls_mode()}</dt>
        <dd data-testid="tls-mode">
          {#if mode}{sslModeLabel(mode)}
            <span class="font-mono text-xs text-text-secondary">({mode})</span>{:else}<Unknown
              reason={m.conn_tls_unknown()}
            />{/if}
        </dd>
        <dt class="text-text-secondary">{m.conn_ca_pinned()}</dt>
        <dd>
          {#if connection.ca_bundle_fingerprint}
            <Fingerprint value={connection.ca_bundle_fingerprint} />
          {:else}{m.conn_ca_not_pinned()}{/if}
        </dd>
      </dl>
      {#if caps?.ssl_advisory}
        <SslAdvisoryBanner advisory={caps.ssl_advisory} />
      {/if}
    </section>

    <section
      class="flex flex-col gap-3 rounded-xl border bg-surface p-4"
      aria-labelledby="ext-title"
      data-testid="extensions-card"
    >
      <h2 id="ext-title" class="font-medium">{m.conn_extensions_title()}</h2>
      {#if caps && caps.extensions.length > 0}
        <ul class="flex flex-wrap gap-2">
          {#each caps.extensions as ext (ext.name)}
            <li>
              <Badge variant="outline" class="gap-1">
                <PuzzleIcon aria-hidden="true" />{ext.name}
                {#if ext.installed_version}<span class="text-text-secondary"
                    >{ext.installed_version}</span
                  >{/if}
              </Badge>
            </li>
          {/each}
        </ul>
      {:else}
        <p class="text-sm text-text-secondary">{m.conn_extensions_none()}</p>
      {/if}
    </section>

    {#if allowed("monitoring.read")}
      <section
        class="flex flex-col gap-3 rounded-xl border bg-surface p-4"
        aria-labelledby="monitoring-summary-title"
        data-testid="overview-monitoring-card"
      >
        <div class="flex items-center justify-between gap-2">
          <h2 id="monitoring-summary-title" class="flex items-center gap-2 font-medium">
            <ActivityIcon class="size-4 text-text-secondary" aria-hidden="true" />
            {m.conn_monitoring_summary_title()}
          </h2>
          <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- direct route path -->
          <Button
            size="sm"
            variant="outline"
            href={`/w/${data.workspaceId}/c/${connection.id}/monitoring`}
          >
            {m.conn_open_monitoring()}
          </Button>
        </div>
        {#if monitoringOverview.isPending && !monitoringOverview.data}
          <Skeleton class="h-16 w-full" data-testid="overview-monitoring-loading" />
        {:else if monitoringOverview.isError}
          {@const failure = classifyMonitoringFailure(monitoringOverview.error)}
          {#if failure.kind === "plan_gate"}
            <p class="text-sm text-text-secondary" data-testid="overview-monitoring-plan-gate">
              {m.monitoring_upgrade_team()}
            </p>
          {:else}
            <ErrorState
              error={presentError(monitoringOverview.error, {}, { operation: "read" })}
              onRetry={() => void monitoringOverview.refetch()}
            />
          {/if}
        {:else if monitoringOverview.data}
          {@const ov = monitoringOverview.data}
          <dl class="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
            <dt class="text-text-secondary">{m.monitoring_overview_size()}</dt>
            <dd class="tabular-nums">
              {#if ov.total_size}{ov.total_size}{:else}<Unknown />{/if}
            </dd>
            <dt class="text-text-secondary">{m.monitoring_overview_connections()}</dt>
            <dd class="tabular-nums">
              {#if ov.active_connections != null && ov.max_connections != null}
                {ov.active_connections} / {ov.max_connections}
              {:else if ov.active_connections != null}
                {ov.active_connections} / —
              {:else}
                <Unknown />
              {/if}
            </dd>
            <dt class="text-text-secondary">{m.monitoring_overview_cache_hit()}</dt>
            <dd class="tabular-nums">
              {#if ov.cache_hit_ratio != null}{ov.cache_hit_ratio}%{:else}<Unknown />{/if}
            </dd>
          </dl>
        {/if}
      </section>
    {/if}

    {#if allowed("backups.read")}
      <section
        class="flex flex-col gap-3 rounded-xl border bg-surface p-4"
        aria-labelledby="recent-backups-title"
        data-testid="overview-backups-card"
      >
        <div class="flex items-center justify-between gap-2">
          <h2 id="recent-backups-title" class="flex items-center gap-2 font-medium">
            <ArchiveIcon class="size-4 text-text-secondary" aria-hidden="true" />
            {m.conn_recent_backups_title()}
          </h2>
          <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- direct route path -->
          <Button
            size="sm"
            variant="outline"
            href={`/w/${data.workspaceId}/c/${connection.id}/backups`}
          >
            {m.conn_open_backups()}
          </Button>
        </div>
        {#if recentBackups.isPending && !recentBackups.data}
          <Skeleton class="h-16 w-full" data-testid="overview-backups-loading" />
        {:else if recentBackups.isError}
          <ErrorState
            error={presentError(recentBackups.error, {}, { operation: "read" })}
            onRetry={() => void recentBackups.refetch()}
          />
        {:else if recentBackups.data}
          {#if recentBackups.data.backups.length === 0}
            <p class="text-sm text-text-secondary">{m.backup_no_backups_title()}</p>
          {:else}
            <ul class="flex flex-col gap-2 text-sm">
              {#each recentBackups.data.backups.slice(0, 3) as item (item.id)}
                <li class="flex items-center justify-between gap-2">
                  <span class="truncate font-medium">{item.label}</span>
                  <div class="flex items-center gap-2">
                    <span class="text-xs text-text-secondary tabular-nums">
                      {item.size_bytes !== null && item.size_bytes !== undefined
                        ? (formatBytes(item.size_bytes, locale) ?? "—")
                        : "—"}
                    </span>
                    <StatusBadge kind="backup" value={item.status} />
                  </div>
                </li>
              {/each}
            </ul>
          {/if}
        {/if}
      </section>
    {/if}
  </div>
</div>
