<script lang="ts">
  import { createQuery, useQueryClient } from "@tanstack/svelte-query";
  import AlertTriangleIcon from "@lucide/svelte/icons/alert-triangle";
  import CalendarClockIcon from "@lucide/svelte/icons/calendar-clock";
  import LoaderCircleIcon from "@lucide/svelte/icons/loader-circle";
  import Trash2Icon from "@lucide/svelte/icons/trash-2";
  import { toast } from "svelte-sonner";
  import {
    browserClient,
    classifyBackupFailure,
    deleteBackupSchedule,
    getBackupSchedule,
    isApiError,
    saveBackupSchedule,
    workspace,
    type PlanCode,
    type ScheduleResponse,
  } from "#lib/api/index.ts";
  import ConfirmDialog from "#lib/components/confirm/ConfirmDialog.svelte";
  import ErrorState from "#lib/components/states/ErrorState.svelte";
  import * as Alert from "#lib/components/ui/alert/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import * as Card from "#lib/components/ui/card/index.ts";
  import { Checkbox } from "#lib/components/ui/checkbox/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import { Label } from "#lib/components/ui/label/index.ts";
  import * as Select from "#lib/components/ui/select/index.ts";
  import { Skeleton } from "#lib/components/ui/skeleton/index.ts";
  import { allowedSchedulePresets, type SchedulePresetId } from "#lib/domain/backups/backup.ts";
  import { formatAbsolute } from "#lib/domain/format/time.ts";
  import { backupKeys } from "#lib/features/backups/keys.ts";
  import { presentError } from "#lib/features/errors/present.ts";
  import { seedFromLoad } from "#lib/features/query/seed.ts";
  import { m } from "#paraglide/messages.js";
  import { getLocale } from "#paraglide/runtime.js";

  let {
    workspaceId,
    connectionId,
    tier,
    canAdmin,
    initialSchedule,
    loadedAt,
  }: {
    workspaceId: string;
    connectionId: string;
    tier: PlanCode | null;
    canAdmin: boolean;
    initialSchedule: ScheduleResponse | null;
    loadedAt: number;
  } = $props();

  const id = $props.id();
  const queryClient = useQueryClient();
  const locale = $derived(getLocale());
  const scope = $derived(workspace(workspaceId));

  const presets = $derived(allowedSchedulePresets(tier));
  const isExplorer = $derived(tier === "explorer" || presets.length === 0);

  const PRESET_LABEL = {
    every_15m: m.backup_schedule_preset_every_15m,
    hourly: m.backup_schedule_preset_hourly,
    every_6h: m.backup_schedule_preset_every_6h,
    daily_2am: m.backup_schedule_preset_daily_2am,
    weekly_sunday: m.backup_schedule_preset_weekly_sunday,
  } satisfies Record<SchedulePresetId, () => string>;

  const scheduleQuery = createQuery(() => ({
    queryKey: backupKeys.schedule(scope, connectionId),
    queryFn: async ({ signal }) => {
      try {
        return await getBackupSchedule(browserClient(scope), connectionId, signal);
      } catch (failure) {
        if (isApiError(failure) && failure.status === 404) return null;
        throw failure;
      }
    },
    enabled: !isExplorer,
    ...(initialSchedule ? seedFromLoad<ScheduleResponse | null>(initialSchedule, loadedAt) : {}),
  }));

  let cron = $state("0 2 * * *");
  let labelTemplate = $state("scheduled-{date}");
  let format = $state<"calyph" | "sql">("calyph");
  let schemaOnly = $state(false);
  let hydratedId = $state<string | null>(null);
  let saving = $state(false);
  let errorText = $state<string | null>(null);
  let deleteOpen = $state(false);
  let deleteError = $state<string | null>(null);

  $effect(() => {
    const current = scheduleQuery.data;
    if (!current || hydratedId === current.id) return;
    hydratedId = current.id;
    cron = current.cron;
    labelTemplate = current.label_template ?? "scheduled-{date}";
    format = (current.format as "calyph" | "sql" | undefined) ?? "calyph";
    schemaOnly = current.schema_only ?? false;
  });

  const activePresetLabel = $derived.by(() => {
    const found = presets.find((p) => p.cron === cron);
    return found ? PRESET_LABEL[found.id]() : cron;
  });

  async function save(event: SubmitEvent) {
    event.preventDefault();
    if (saving || !canAdmin) return;
    saving = true;
    errorText = null;
    try {
      await saveBackupSchedule(browserClient(scope), connectionId, {
        cron,
        label_template: labelTemplate.trim() || "scheduled-{date}",
        format,
        schema_only: schemaOnly,
      });
      toast.success(m.backup_schedule_saved_toast());
      await queryClient.invalidateQueries({ queryKey: backupKeys.schedule(scope, connectionId) });
    } catch (failure) {
      errorText = classifyBackupFailure(failure).message;
    } finally {
      saving = false;
    }
  }

  async function confirmDelete(signal: AbortSignal) {
    deleteError = null;
    try {
      await deleteBackupSchedule(browserClient(scope), connectionId, signal);
      hydratedId = null;
      await queryClient.invalidateQueries({ queryKey: backupKeys.schedule(scope, connectionId) });
      toast.success(m.backup_schedule_deleted_toast());
    } catch (failure) {
      deleteError = classifyBackupFailure(failure).message;
      throw failure;
    }
  }
</script>

{#if isExplorer}
  <Alert.Root data-testid="schedule-explorer-gate">
    <CalendarClockIcon class="size-4" aria-hidden="true" />
    <Alert.Description>{m.backup_schedule_explorer_note()}</Alert.Description>
  </Alert.Root>
{:else if scheduleQuery.isPending && scheduleQuery.data === undefined}
  <Skeleton class="h-48 w-full" />
{:else if scheduleQuery.isError}
  <ErrorState
    error={presentError(scheduleQuery.error, {}, { operation: "read" })}
    onRetry={() => void scheduleQuery.refetch()}
  />
{:else}
  <Card.Root data-testid="backup-schedule-tab">
    <Card.Header>
      <Card.Title class="text-base">{m.backup_tab_schedule()}</Card.Title>
      {#if scheduleQuery.data?.next_run}
        <Card.Description>
          {m.backup_schedule_next_run({
            time: formatAbsolute(scheduleQuery.data.next_run, undefined, locale) ?? "—",
          })}
        </Card.Description>
      {/if}
    </Card.Header>
    <Card.Content>
      <form class="flex flex-col gap-4" onsubmit={save}>
        {#if errorText}
          <Alert.Root variant="destructive" data-testid="schedule-error">
            <AlertTriangleIcon class="size-4" aria-hidden="true" />
            <Alert.Description>{errorText}</Alert.Description>
          </Alert.Root>
        {/if}

        <div class="grid gap-4 sm:grid-cols-2">
          <div class="flex flex-col gap-1.5">
            <Label for="{id}-preset">{m.backup_schedule_preset()}</Label>
            <Select.Root
              type="single"
              value={cron}
              disabled={!canAdmin || saving}
              onValueChange={(next) => {
                if (next) cron = next;
              }}
            >
              <Select.Trigger id="{id}-preset" class="w-full" data-testid="schedule-preset">
                {activePresetLabel}
              </Select.Trigger>
              <Select.Content>
                {#each presets as preset (preset.id)}
                  <Select.Item value={preset.cron} label={PRESET_LABEL[preset.id]()}>
                    {PRESET_LABEL[preset.id]()}
                  </Select.Item>
                {/each}
              </Select.Content>
            </Select.Root>
          </div>

          <div class="flex flex-col gap-1.5">
            <Label for="{id}-template">{m.backup_schedule_label_template()}</Label>
            <Input
              id="{id}-template"
              bind:value={labelTemplate}
              disabled={!canAdmin || saving}
              data-testid="schedule-label-template"
            />
          </div>

          <div class="flex flex-col gap-1.5">
            <Label for="{id}-format">{m.backup_format()}</Label>
            <Select.Root
              type="single"
              value={format}
              disabled={!canAdmin || saving}
              onValueChange={(next) => {
                if (next === "calyph" || next === "sql") format = next;
              }}
            >
              <Select.Trigger id="{id}-format" class="w-full">
                {format === "calyph" ? m.backup_format_calyph() : m.backup_format_sql()}
              </Select.Trigger>
              <Select.Content>
                <Select.Item value="calyph" label={m.backup_format_calyph()}>
                  {m.backup_format_calyph()}
                </Select.Item>
                <Select.Item value="sql" label={m.backup_format_sql()}>
                  {m.backup_format_sql()}
                </Select.Item>
              </Select.Content>
            </Select.Root>
          </div>
        </div>

        <label class="flex items-center gap-2 text-sm">
          <Checkbox bind:checked={schemaOnly} disabled={!canAdmin || saving} />
          {m.backup_schema_only()}
        </label>

        {#if canAdmin}
          <div class="flex flex-wrap items-center gap-2">
            <Button type="submit" disabled={saving} data-testid="schedule-save-btn">
              {#if saving}
                <LoaderCircleIcon class="size-4 animate-spin" aria-hidden="true" />
              {/if}
              {m.backup_schedule_save()}
            </Button>
            {#if scheduleQuery.data}
              <Button
                type="button"
                variant="destructive"
                disabled={saving}
                onclick={() => (deleteOpen = true)}
                data-testid="schedule-delete-btn"
              >
                <Trash2Icon class="size-4" aria-hidden="true" />
                {m.backup_schedule_delete()}
              </Button>
            {/if}
          </div>
        {/if}
      </form>
    </Card.Content>
  </Card.Root>
{/if}

<ConfirmDialog
  bind:open={deleteOpen}
  title={m.backup_schedule_delete()}
  target={activePresetLabel}
  consequence={m.backup_schedule_delete_consequence()}
  confirmLabel={m.backup_schedule_delete()}
  destructive={true}
  onConfirm={confirmDelete}
>
  {#if deleteError}
    <p class="text-sm text-error" role="alert">{deleteError}</p>
  {/if}
</ConfirmDialog>
