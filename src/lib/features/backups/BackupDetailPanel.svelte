<script lang="ts">
  import { createQuery, useQueryClient } from "@tanstack/svelte-query";
  import AlertTriangleIcon from "@lucide/svelte/icons/alert-triangle";
  import DownloadIcon from "@lucide/svelte/icons/download";
  import LoaderCircleIcon from "@lucide/svelte/icons/loader-circle";
  import RotateCwIcon from "@lucide/svelte/icons/rotate-cw";
  import ShieldCheckIcon from "@lucide/svelte/icons/shield-check";
  import Trash2Icon from "@lucide/svelte/icons/trash-2";
  import { toast } from "svelte-sonner";
  import {
    browserClient,
    classifyBackupFailure,
    deleteBackup,
    downloadBackup,
    getBackup,
    getBackupHealth,
    triggerBackupDrill,
    workspace,
    type BackupDownloadLink,
    type BackupFailure,
  } from "#lib/api/index.ts";
  import StatusBadge from "#lib/components/badges/StatusBadge.svelte";
  import ConfirmDialog from "#lib/components/confirm/ConfirmDialog.svelte";
  import ErrorState from "#lib/components/states/ErrorState.svelte";
  import * as Alert from "#lib/components/ui/alert/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { Skeleton } from "#lib/components/ui/skeleton/index.ts";
  import * as Tabs from "#lib/components/ui/tabs/index.ts";
  import { extractDownloadFilename } from "#lib/domain/backups/backup.ts";
  import { formatBytes } from "#lib/domain/format/quantity.ts";
  import { formatAbsolute } from "#lib/domain/format/time.ts";
  import { backupKeys } from "#lib/features/backups/keys.ts";
  import { presentError } from "#lib/features/errors/present.ts";
  import { pathOf } from "#lib/features/shell/routes.ts";
  import { m } from "#paraglide/messages.js";
  import { getLocale } from "#paraglide/runtime.js";

  const MAX_RENDERED_PART_BUTTONS = 20;

  let {
    workspaceId,
    connectionId,
    backupId,
    canAdmin,
    canRestore,
    canRunDrill,
    onDeleted,
  }: {
    workspaceId: string;
    connectionId: string;
    backupId: string;
    canAdmin: boolean;
    canRestore: boolean;
    canRunDrill: boolean;
    onDeleted?: () => void;
  } = $props();

  const queryClient = useQueryClient();
  const locale = $derived(getLocale());
  const scope = $derived(workspace(workspaceId));

  let activeTab = $state<"details" | "health">("details");
  let downloadingPart = $state<number | null>(null);
  let downloadError = $state<string | null>(null);
  let deleteOpen = $state(false);
  let deleteRefusal = $state<BackupFailure | null>(null);
  let drilling = $state(false);
  let drillError = $state<string | null>(null);
  let drillCooldown = $state(0);
  let downloadController: AbortController | null = null;
  let drillController: AbortController | null = null;

  const detailQuery = createQuery(() => ({
    queryKey: backupKeys.detail(scope, connectionId, backupId),
    queryFn: ({ signal }) => getBackup(browserClient(scope), connectionId, backupId, signal),
  }));

  const healthQuery = createQuery(() => ({
    queryKey: backupKeys.health(scope, connectionId, backupId),
    queryFn: ({ signal }) => getBackupHealth(browserClient(scope), connectionId, backupId, signal),
    enabled: activeTab === "health",
  }));

  $effect(() => {
    return () => {
      downloadController?.abort();
      drillController?.abort();
    };
  });

  $effect(() => {
    if (drillCooldown <= 0) return;
    const timer = setInterval(() => {
      drillCooldown = Math.max(0, drillCooldown - 1);
    }, 1000);
    return () => clearInterval(timer);
  });

  function formatCheckDetails(details: unknown): string | null {
    if (!details || typeof details !== "object") return null;
    const entries = Object.entries(details as Record<string, unknown>).filter(
      ([, value]) => value !== null && value !== undefined && value !== ""
    );
    if (entries.length === 0) return null;
    return entries
      .map(([key, value]) => `${key}: ${typeof value === "string" ? value : JSON.stringify(value)}`)
      .join(" · ");
  }

  async function downloadPart(part: number) {
    if (downloadingPart !== null) return;
    downloadController?.abort();
    const controller = new AbortController();
    downloadController = controller;
    downloadingPart = part;
    downloadError = null;
    try {
      const response = await downloadBackup(
        browserClient(scope),
        connectionId,
        backupId,
        { part },
        controller.signal
      );
      if (controller.signal.aborted) return;
      const contentType = response.headers.get("content-type") ?? "";
      if (contentType.includes("application/json")) {
        const link = (await response.json()) as BackupDownloadLink;
        window.open(link.url, "_blank", "noopener,noreferrer");
      } else {
        const blob = await response.blob();
        if (controller.signal.aborted) return;
        const fallback = `${backupId}_${part}.gz`;
        const filename = extractDownloadFilename(response.headers, fallback);
        const objectUrl = URL.createObjectURL(blob);
        try {
          const anchor = document.createElement("a");
          anchor.href = objectUrl;
          anchor.download = filename;
          document.body.appendChild(anchor);
          anchor.click();
          anchor.remove();
        } finally {
          URL.revokeObjectURL(objectUrl);
        }
      }
    } catch (failure) {
      if (controller.signal.aborted) return;
      downloadError = classifyBackupFailure(failure).message;
    } finally {
      if (downloadController === controller) downloadController = null;
      downloadingPart = null;
    }
  }

  async function runDelete(signal: AbortSignal) {
    deleteRefusal = null;
    try {
      await deleteBackup(browserClient(scope), connectionId, backupId, signal);
      await queryClient.invalidateQueries({ queryKey: backupKeys.list(scope, connectionId) });
      toast.success(m.backup_deleted_toast());
      onDeleted?.();
    } catch (failure) {
      deleteRefusal = classifyBackupFailure(failure);
      throw failure;
    }
  }

  async function startDrill() {
    if (drilling || drillCooldown > 0) return;
    drillController?.abort();
    const controller = new AbortController();
    drillController = controller;
    drilling = true;
    drillError = null;
    try {
      await triggerBackupDrill(browserClient(scope), connectionId, backupId, controller.signal);
      if (controller.signal.aborted) return;
      toast.success(m.backup_health_drill_queued());
      await queryClient.invalidateQueries({
        queryKey: backupKeys.health(scope, connectionId, backupId),
      });
    } catch (failure) {
      if (controller.signal.aborted) return;
      const classified = classifyBackupFailure(failure);
      drillError = classified.message;
      if (classified.kind === "rate_limited" && classified.retryAfter) {
        drillCooldown = classified.retryAfter;
      }
    } finally {
      if (drillController === controller) drillController = null;
      drilling = false;
    }
  }
</script>

{#if detailQuery.isPending && !detailQuery.data}
  <Skeleton class="h-48 w-full" />
{:else if detailQuery.isError}
  <ErrorState
    error={presentError(detailQuery.error, {}, { operation: "read" })}
    onRetry={() => void detailQuery.refetch()}
  />
{:else if detailQuery.data}
  {@const item = detailQuery.data}
  <div class="flex flex-col gap-4" data-testid="backup-detail-panel">
    <div class="flex flex-wrap items-center justify-between gap-2">
      <div class="flex items-center gap-2">
        <StatusBadge kind="backup" value={item.status} />
        <span class="font-mono text-xs text-text-secondary">.{item.format}</span>
      </div>
      {#if item.status === "completed" && canRestore}
        <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- pathOf localizes route href -->
        <Button
          size="sm"
          href={pathOf("/w/[workspaceId]/c/[connectionId]/backups/[backupId]/restore", {
            workspaceId,
            connectionId,
            backupId: item.id,
          })}
          data-testid="drawer-restore-link"
        >
          <RotateCwIcon class="size-3.5" aria-hidden="true" />
          {m.backup_restore()}
        </Button>
      {/if}
    </div>

    <Tabs.Root
      value={activeTab}
      onValueChange={(next) => {
        if (next === "details" || next === "health") activeTab = next;
      }}
    >
      <Tabs.List>
        <Tabs.Trigger value="details">{m.backup_drawer_details()}</Tabs.Trigger>
        <Tabs.Trigger value="health" data-testid="drawer-health-tab">
          {m.backup_drawer_health()}
        </Tabs.Trigger>
      </Tabs.List>

      <Tabs.Content value="details" class="flex flex-col gap-4 pt-3">
        {#if item.error}
          <Alert.Root variant="destructive" data-testid="backup-detail-error">
            <AlertTriangleIcon class="size-4" aria-hidden="true" />
            <Alert.Description>{item.error}</Alert.Description>
          </Alert.Root>
        {/if}

        {#if item.unreachable_since}
          <Alert.Root data-testid="backup-detail-unreachable">
            <AlertTriangleIcon class="size-4 text-warning" aria-hidden="true" />
            <Alert.Description>
              {m.backup_unreachable_since({
                time: formatAbsolute(item.unreachable_since, undefined, locale) ?? "—",
              })}
            </Alert.Description>
          </Alert.Root>
        {/if}

        {#if item.privilege_warnings && item.privilege_warnings.length > 0}
          <Alert.Root>
            <AlertTriangleIcon class="size-4 text-warning" aria-hidden="true" />
            <Alert.Description>
              <ul class="list-disc ps-4 text-xs">
                {#each item.privilege_warnings as warning, idx (idx)}
                  <li>{warning}</li>
                {/each}
              </ul>
            </Alert.Description>
          </Alert.Root>
        {/if}

        <dl class="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
          <dt class="text-text-secondary">{m.backup_col_size()}</dt>
          <dd class="tabular-nums">
            {item.size_bytes !== null && item.size_bytes !== undefined
              ? (formatBytes(item.size_bytes, locale) ?? "—")
              : "—"}
          </dd>
          <dt class="text-text-secondary">{m.backup_col_created()}</dt>
          <dd>{formatAbsolute(item.created_at, undefined, locale)}</dd>
          <dt class="text-text-secondary">Parts</dt>
          <dd class="tabular-nums">{item.part_count ?? 1}</dd>
          <dt class="text-text-secondary">Tables</dt>
          <dd class="tabular-nums">{item.table_count ?? "—"}</dd>
          <dt class="text-text-secondary">Rows</dt>
          <dd class="tabular-nums">{item.row_count_total ?? item.total_rows ?? "—"}</dd>
          <dt class="text-text-secondary">Schema</dt>
          <dd class="font-mono text-xs">{item.schema_version ?? "—"}</dd>
          <dt class="text-text-secondary">Storage</dt>
          <dd>{item.storage_id ? "External BYO-S3" : "Calyphant managed"}</dd>
        </dl>

        {#if downloadError}
          <Alert.Root variant="destructive">
            <AlertTriangleIcon class="size-4" aria-hidden="true" />
            <Alert.Description>{downloadError}</Alert.Description>
          </Alert.Root>
        {/if}

        {#if item.status === "completed"}
          {@const totalParts = Math.max(1, item.part_count ?? 1)}
          {@const shownParts = Math.min(totalParts, MAX_RENDERED_PART_BUTTONS)}
          <div class="flex flex-col gap-2">
            <div class="flex flex-wrap gap-2">
              {#each Array.from({ length: shownParts }, (_, idx) => idx + 1) as part (part)}
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={downloadingPart !== null}
                  onclick={() => downloadPart(part)}
                  data-testid={`download-part-${part}`}
                >
                  {#if downloadingPart === part}
                    <LoaderCircleIcon class="size-3.5 animate-spin" aria-hidden="true" />
                  {:else}
                    <DownloadIcon class="size-3.5" aria-hidden="true" />
                  {/if}
                  {totalParts > 1 ? m.backup_download_part({ part }) : m.backup_download()}
                </Button>
              {/each}
            </div>
            {#if totalParts > MAX_RENDERED_PART_BUTTONS}
              <p class="text-xs text-text-secondary" data-testid="backup-parts-overflow">
                {m.backup_parts_more({ shown: MAX_RENDERED_PART_BUTTONS, total: totalParts })}
              </p>
            {/if}
          </div>
        {/if}

        {#if canAdmin}
          <div class="border-t pt-3">
            <Button
              type="button"
              variant="destructive"
              size="sm"
              onclick={() => {
                deleteRefusal = null;
                deleteOpen = true;
              }}
              data-testid="drawer-delete-backup"
            >
              <Trash2Icon class="size-3.5" aria-hidden="true" />
              {m.backup_delete()}
            </Button>
          </div>
        {/if}
      </Tabs.Content>

      <Tabs.Content value="health" class="flex flex-col gap-4 pt-3">
        <Alert.Root>
          <ShieldCheckIcon class="size-4" aria-hidden="true" />
          <Alert.Description class="text-xs">
            {m.backup_health_lite_caveat()}
          </Alert.Description>
        </Alert.Root>

        {#if drillError}
          <Alert.Root variant="destructive">
            <AlertTriangleIcon class="size-4" aria-hidden="true" />
            <Alert.Description>{drillError}</Alert.Description>
          </Alert.Root>
        {/if}

        {#if healthQuery.isPending && !healthQuery.data}
          <Skeleton class="h-24 w-full" />
        {:else if healthQuery.isError}
          <ErrorState
            error={presentError(healthQuery.error, {}, { operation: "read" })}
            onRetry={() => void healthQuery.refetch()}
          />
        {:else if healthQuery.data}
          {@const health = healthQuery.data}
          {#if canRunDrill}
            <div class="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={drilling || drillCooldown > 0 || !health.drill_supported}
                onclick={startDrill}
                data-testid="run-drill-btn"
              >
                {#if drilling}
                  <LoaderCircleIcon class="size-3.5 animate-spin" aria-hidden="true" />
                {/if}
                {m.backup_health_run_drill()}
              </Button>
              {#if !health.drill_supported}
                <span class="text-xs text-text-secondary">
                  {health.drill_reason ?? m.backup_health_drill_sql_only()}
                </span>
              {:else if drillCooldown > 0}
                <span class="text-xs text-text-secondary tabular-nums">
                  {m.monitoring_cooldown({ seconds: drillCooldown })}
                </span>
              {/if}
            </div>
          {/if}

          {#if health.checks.length === 0}
            <p class="text-sm text-text-secondary">{m.backup_health_no_checks()}</p>
          {:else}
            <ul class="flex flex-col gap-2" data-testid="backup-health-checks">
              {#each health.checks as check, idx (`${check.kind}:${check.created_at}:${idx}`)}
                {@const detailText = formatCheckDetails(check.details)}
                <li class="flex flex-col gap-1 rounded-lg border p-3 text-sm">
                  <div class="flex items-center justify-between gap-2">
                    <span class="font-medium">{check.kind}</span>
                    <span class="font-mono text-xs">{check.outcome}</span>
                  </div>
                  {#if check.caveat}
                    <p class="text-xs text-text-secondary">{check.caveat}</p>
                  {/if}
                  {#if detailText}
                    <p class="font-mono text-xs break-words text-text-secondary">{detailText}</p>
                  {/if}
                  <p class="text-xs text-text-secondary">
                    {formatAbsolute(check.created_at, undefined, locale)}
                  </p>
                </li>
              {/each}
            </ul>
          {/if}
        {/if}
      </Tabs.Content>
    </Tabs.Root>
  </div>

  <ConfirmDialog
    bind:open={deleteOpen}
    title={m.backup_delete_confirm_title({ label: item.label })}
    target={item.label}
    consequence={m.backup_delete_confirm_body({ label: item.label })}
    confirmLabel={deleteRefusal?.kind === "delete_partial"
      ? m.backup_delete_retry()
      : m.backup_delete()}
    cancellable={false}
    destructive={true}
    onConfirm={runDelete}
  >
    {#if deleteRefusal}
      <Alert.Root variant="destructive" data-testid="backup-delete-error">
        <AlertTriangleIcon class="size-4" aria-hidden="true" />
        <Alert.Description>
          {#if deleteRefusal.kind === "delete_partial" && deleteRefusal.failedParts !== null}
            {m.backup_delete_partial_error({
              failed: deleteRefusal.failedParts,
              total: item.part_count ?? deleteRefusal.failedParts,
            })}
          {:else}
            {deleteRefusal.message}
          {/if}
        </Alert.Description>
      </Alert.Root>
    {/if}
  </ConfirmDialog>
{/if}
