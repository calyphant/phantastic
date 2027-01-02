<script lang="ts">
  import { goto } from "$app/navigation";
  import { page } from "$app/state";
  import { createInfiniteQuery, createQuery, useQueryClient } from "@tanstack/svelte-query";
  import ArchiveIcon from "@lucide/svelte/icons/archive";
  import HardDriveIcon from "@lucide/svelte/icons/hard-drive";
  import PlusIcon from "@lucide/svelte/icons/plus";
  import UploadIcon from "@lucide/svelte/icons/upload";
  import {
    browserClient,
    listBackups,
    listRestoreSessions,
    workspace,
    type BackupListItem,
    type BackupListResponse,
    type PlanCode,
    type RestoreSessionListResponse,
    type ScheduleResponse,
    type StorageConfigState,
  } from "#lib/api/index.ts";
  import StatusBadge from "#lib/components/badges/StatusBadge.svelte";
  import PageHeader from "#lib/components/page/PageHeader.svelte";
  import EmptyState from "#lib/components/states/EmptyState.svelte";
  import ErrorState from "#lib/components/states/ErrorState.svelte";
  import * as Alert from "#lib/components/ui/alert/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { Skeleton } from "#lib/components/ui/skeleton/index.ts";
  import * as Table from "#lib/components/ui/table/index.ts";
  import * as Tabs from "#lib/components/ui/tabs/index.ts";
  import { can, type AccessContext } from "#lib/domain/access/can.ts";
  import { formatBytes } from "#lib/domain/format/quantity.ts";
  import { formatAbsolute } from "#lib/domain/format/time.ts";
  import { backupKeys } from "#lib/features/backups/keys.ts";
  import { presentError } from "#lib/features/errors/present.ts";
  import { seedFromLoad } from "#lib/features/query/seed.ts";
  import { subscribe } from "#lib/features/realtime/dispatch.ts";
  import { usePanelHost } from "#lib/features/shell/panel.svelte.ts";
  import { pathOf } from "#lib/features/shell/routes.ts";
  import { m } from "#paraglide/messages.js";
  import { getLocale } from "#paraglide/runtime.js";
  import BackupDetailPanel from "./BackupDetailPanel.svelte";
  import BackupDiffTab from "./BackupDiffTab.svelte";
  import BackupScheduleTab from "./BackupScheduleTab.svelte";
  import CreateBackupDialog from "./CreateBackupDialog.svelte";
  import ImportBackupDialog from "./ImportBackupDialog.svelte";
  import OpenRestoreSessionsBanner from "./OpenRestoreSessionsBanner.svelte";

  const POLL_MAX_TICKS = 60;
  const PAGE_SIZE = 50;

  let {
    workspaceId,
    connectionId,
    connectionName,
    role,
    guest,
    impersonating,
    tier,
    initialBackups,
    initialSessions,
    initialSchedule,
    storageConfig,
    loadedAt,
  }: {
    workspaceId: string;
    connectionId: string;
    connectionName: string;
    role: string | null | undefined;
    guest: boolean;
    impersonating: boolean;
    tier: PlanCode | null;
    initialBackups: BackupListResponse | null;
    initialSessions: RestoreSessionListResponse | null;
    initialSchedule: ScheduleResponse | null;
    storageConfig: StorageConfigState | null;
    loadedAt: number;
  } = $props();

  const queryClient = useQueryClient();
  const panel = usePanelHost();
  const locale = $derived(getLocale());
  const scope = $derived(workspace(workspaceId));

  const ctx = $derived<AccessContext>({ role, guest, impersonating });
  const canCreate = $derived(can("backups.create", ctx).allowed);
  const canAdmin = $derived(can("backups.admin", ctx).allowed);
  const canReadSessions = $derived(can("restore.read", ctx).allowed);
  const canRestore = $derived(can("restore.run", ctx).allowed);

  let createOpen = $state(false);
  let importOpen = $state(false);
  let selectedBackupId = $state<string | null>(null);
  let highlightedIds = $state<Set<string>>(new Set());
  let pollTimedOut = $state(false);

  const tab = $derived.by(() => {
    const raw = page.url.searchParams.get("tab");
    if (raw === "schedule" || raw === "diff") return raw;
    return "list";
  });

  function setTab(next: string) {
    if (next !== "list" && next !== "schedule" && next !== "diff") return;
    const url = new URL(page.url.href);
    if (next === "list") url.searchParams.delete("tab");
    else url.searchParams.set("tab", next);
    // eslint-disable-next-line svelte/no-navigation-without-resolve -- preserving route URL query
    void goto(url.toString(), { replace: true, reset: false });
  }

  const backupsQuery = createInfiniteQuery(() => ({
    queryKey: backupKeys.list(scope, connectionId, { limit: PAGE_SIZE, offset: 0 }),
    initialPageParam: 0,
    queryFn: ({ pageParam, signal }) =>
      listBackups(
        browserClient(scope),
        connectionId,
        { limit: PAGE_SIZE, offset: pageParam },
        signal
      ),
    getNextPageParam: (lastPage, allPages) => {
      if (lastPage.backups.length === 0) return undefined;
      const loaded = allPages.reduce((sum, pageData) => sum + pageData.backups.length, 0);
      return loaded < lastPage.total ? loaded : undefined;
    },
    ...(initialBackups
      ? {
          initialData: { pages: [initialBackups], pageParams: [0] },
          initialDataUpdatedAt: loadedAt,
        }
      : {}),
  }));

  const sessionsQuery = createQuery(() => ({
    queryKey: backupKeys.restoreSessions(scope, connectionId),
    queryFn: ({ signal }) =>
      listRestoreSessions(browserClient(scope), connectionId, undefined, signal),
    enabled: canReadSessions,
    ...(initialSessions ? seedFromLoad(initialSessions, loadedAt) : {}),
  }));

  const backups = $derived.by(() => {
    const seen: Record<string, true> = Object.create(null) as Record<string, true>;
    const rows: BackupListItem[] = [];
    for (const pageData of backupsQuery.data?.pages ?? []) {
      for (const item of pageData.backups) {
        if (seen[item.id]) continue;
        seen[item.id] = true;
        rows.push(item);
      }
    }
    return rows;
  });
  const totalBackups = $derived(backupsQuery.data?.pages.at(-1)?.total ?? backups.length);
  const hasMoreBackups = $derived(Boolean(backupsQuery.hasNextPage));
  const hasInFlightBackup = $derived(
    backups.some((item) => item.status === "pending" || item.status === "running")
  );

  // Scope-filtered WebSocket subscription + bounded fallback refresh while a backup is running.
  $effect(() => {
    const wsScope = { workspaceId, connectionId };
    const offProgress = subscribe("backup_progress", wsScope, () => {
      void queryClient.invalidateQueries({ queryKey: backupKeys.list(scope, connectionId) });
    });
    const offDrill = subscribe("drill_progress", wsScope, () => {
      void queryClient.invalidateQueries({ queryKey: backupKeys.list(scope, connectionId) });
    });
    return () => {
      offProgress();
      offDrill();
    };
  });

  $effect(() => {
    if (!hasInFlightBackup) {
      pollTimedOut = false;
      return;
    }
    let ticks = 0;
    const timer = setInterval(() => {
      ticks++;
      if (ticks > POLL_MAX_TICKS) {
        clearInterval(timer);
        pollTimedOut = true;
        return;
      }
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      void queryClient.invalidateQueries({ queryKey: backupKeys.list(scope, connectionId) });
    }, 5_000);
    return () => clearInterval(timer);
  });

  function manualRefreshBackups() {
    pollTimedOut = false;
    void backupsQuery.refetch();
  }

  async function handleCreated(id: string) {
    highlightedIds = new Set();
    const refetched = await backupsQuery.refetch();
    const match = refetched.data?.pages
      .flatMap((pageData) => pageData.backups)
      .find((b) => b.id === id);
    if (match) openDetail(match.id, match.label);
  }

  function openDetail(backupId: string, backupLabel: string) {
    selectedBackupId = backupId;
    panel?.open({
      id: `backup-detail:${backupId}`,
      title: backupLabel,
      content: detailSnippet,
      size: "wide",
      onClose: () => {
        if (selectedBackupId === backupId) selectedBackupId = null;
      },
    });
  }
</script>

{#snippet detailSnippet()}
  {#if selectedBackupId}
    <BackupDetailPanel
      {workspaceId}
      {connectionId}
      backupId={selectedBackupId}
      {canAdmin}
      {canRestore}
      canRunDrill={canCreate}
      onDeleted={() => {
        panel?.close();
        selectedBackupId = null;
      }}
    />
  {/if}
{/snippet}

<PageHeader title={m.backup_title()} lead={`${connectionName} · ${m.backup_lead()}`}>
  {#snippet actions()}
    {#if canAdmin}
      <Button
        type="button"
        variant="outline"
        onclick={() => (importOpen = true)}
        data-testid="open-import-backup-btn"
      >
        <UploadIcon class="size-4" aria-hidden="true" />
        {m.backup_import_calyph()}
      </Button>
    {/if}
    {#if canCreate}
      <Button
        type="button"
        disabled={hasInFlightBackup}
        onclick={() => (createOpen = true)}
        data-testid="open-create-backup-btn"
      >
        <PlusIcon class="size-4" aria-hidden="true" />
        {m.backup_new()}
      </Button>
    {/if}
  {/snippet}
</PageHeader>

<div class="flex flex-col gap-4">
  {#if storageConfig?.enabled && storageConfig.current_storage}
    <Alert.Root data-testid="backups-external-storage-banner">
      <HardDriveIcon class="size-4" aria-hidden="true" />
      <Alert.Description class="flex flex-wrap items-center justify-between gap-2">
        <span>
          {m.backup_storage_pool_banner({
            provider: storageConfig.current_storage.provider,
            bucket: storageConfig.current_storage.bucket,
          })}
        </span>
        {#if canAdmin}
          <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- pathOf localizes route href -->
          <Button
            size="sm"
            variant="outline"
            href={pathOf("/w/[workspaceId]/settings/backup-storage", { workspaceId })}
          >
            {m.backup_storage_manage_link()}
          </Button>
        {/if}
      </Alert.Description>
    </Alert.Root>
  {/if}

  {#if pollTimedOut}
    <Alert.Root data-testid="backups-poll-timeout-alert">
      <Alert.Description class="flex flex-wrap items-center justify-between gap-2">
        <span>{m.backup_poll_timed_out()}</span>
        <Button
          type="button"
          size="sm"
          variant="outline"
          onclick={manualRefreshBackups}
          data-testid="backups-poll-refresh-btn"
        >
          {m.conn_refresh()}
        </Button>
      </Alert.Description>
    </Alert.Root>
  {/if}

  {#if canReadSessions && sessionsQuery.isError}
    <div data-testid="restore-sessions-error">
      <ErrorState
        error={presentError(sessionsQuery.error, {}, { operation: "read" })}
        onRetry={() => void sessionsQuery.refetch()}
      />
    </div>
  {:else if sessionsQuery.data}
    <OpenRestoreSessionsBanner
      {workspaceId}
      {connectionId}
      sessions={sessionsQuery.data.sessions}
    />
  {/if}

  <Tabs.Root value={tab} onValueChange={setTab}>
    <Tabs.List>
      <Tabs.Trigger value="list" data-testid="backups-tab-list">{m.backup_tab_list()}</Tabs.Trigger>
      <Tabs.Trigger value="schedule" data-testid="backups-tab-schedule">
        {m.backup_tab_schedule()}
      </Tabs.Trigger>
      <Tabs.Trigger value="diff" data-testid="backups-tab-diff">{m.backup_tab_diff()}</Tabs.Trigger>
    </Tabs.List>

    <Tabs.Content value="list" class="pt-4">
      {#if backupsQuery.isPending && !backupsQuery.data}
        <Skeleton class="h-48 w-full" data-testid="backups-loading" />
      {:else if backupsQuery.isError}
        <ErrorState
          error={presentError(backupsQuery.error, {}, { operation: "read" })}
          onRetry={() => void backupsQuery.refetch()}
        />
      {:else if backups.length === 0}
        <EmptyState
          icon={ArchiveIcon}
          title={m.backup_no_backups_title()}
          description={m.backup_no_backups_desc()}
        />
      {:else}
        <div class="rounded-lg border">
          <Table.Root>
            <Table.Header>
              <Table.Row>
                <Table.Head>{m.backup_col_label()}</Table.Head>
                <Table.Head>{m.backup_col_format()}</Table.Head>
                <Table.Head>{m.backup_col_status()}</Table.Head>
                <Table.Head class="text-right">{m.backup_col_size()}</Table.Head>
                <Table.Head>{m.backup_col_created()}</Table.Head>
                <Table.Head class="text-right">{m.backup_col_actions()}</Table.Head>
              </Table.Row>
            </Table.Header>
            <Table.Body>
              {#each backups as item (item.id)}
                <Table.Row
                  data-testid={`backup-row-${item.id}`}
                  class={highlightedIds.has(item.id) ? "bg-warning-subtle" : ""}
                >
                  <Table.Cell class="font-medium">
                    <button
                      type="button"
                      class="text-left hover:underline focus-visible:underline"
                      onclick={() => openDetail(item.id, item.label)}
                      data-testid={`backup-open-${item.id}`}
                    >
                      {item.label}
                    </button>
                  </Table.Cell>
                  <Table.Cell class="font-mono text-xs">{item.format}</Table.Cell>
                  <Table.Cell>
                    <StatusBadge kind="backup" value={item.status} />
                  </Table.Cell>
                  <Table.Cell class="text-right tabular-nums">
                    {item.size_bytes !== null && item.size_bytes !== undefined
                      ? (formatBytes(item.size_bytes, locale) ?? "—")
                      : "—"}
                  </Table.Cell>
                  <Table.Cell class="text-sm text-text-secondary">
                    {formatAbsolute(item.created_at, undefined, locale)}
                  </Table.Cell>
                  <Table.Cell class="text-right">
                    <div class="inline-flex items-center gap-1">
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onclick={() => openDetail(item.id, item.label)}
                      >
                        {m.backup_drawer_details()}
                      </Button>
                      {#if item.status === "completed" && canRestore}
                        <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- pathOf localizes route href -->
                        <Button
                          size="sm"
                          variant="outline"
                          href={pathOf(
                            "/w/[workspaceId]/c/[connectionId]/backups/[backupId]/restore",
                            { workspaceId, connectionId, backupId: item.id }
                          )}
                          data-testid={`backup-restore-${item.id}`}
                        >
                          {m.backup_restore()}
                        </Button>
                      {/if}
                    </div>
                  </Table.Cell>
                </Table.Row>
              {/each}
            </Table.Body>
          </Table.Root>
        </div>
        {#if hasMoreBackups}
          <div class="mt-3 flex justify-center">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={backupsQuery.isFetchingNextPage}
              onclick={() => void backupsQuery.fetchNextPage()}
              data-testid="backups-load-more-btn"
            >
              Load more ({backups.length} of {totalBackups})
            </Button>
          </div>
        {/if}
      {/if}
    </Tabs.Content>

    <Tabs.Content value="schedule" class="pt-4">
      <BackupScheduleTab
        {workspaceId}
        {connectionId}
        {tier}
        {canAdmin}
        {initialSchedule}
        {loadedAt}
      />
    </Tabs.Content>

    <Tabs.Content value="diff" class="pt-4">
      <BackupDiffTab {workspaceId} {connectionId} {backups} />
    </Tabs.Content>
  </Tabs.Root>
</div>

<CreateBackupDialog
  bind:open={createOpen}
  {workspaceId}
  {connectionId}
  onCreated={(id) => void handleCreated(id)}
  onSuggestDeletions={(ids) => {
    highlightedIds = new Set(ids);
  }}
/>

<ImportBackupDialog bind:open={importOpen} {workspaceId} {connectionId} />
