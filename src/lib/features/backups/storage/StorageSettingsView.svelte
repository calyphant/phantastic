<script lang="ts">
  import { useQueryClient } from "@tanstack/svelte-query";
  import AlertTriangleIcon from "@lucide/svelte/icons/alert-triangle";
  import CheckCircle2Icon from "@lucide/svelte/icons/check-circle-2";
  import HardDriveIcon from "@lucide/svelte/icons/hard-drive";
  import LoaderCircleIcon from "@lucide/svelte/icons/loader-circle";
  import RotateCwIcon from "@lucide/svelte/icons/rotate-cw";
  import Trash2Icon from "@lucide/svelte/icons/trash-2";
  import { untrack } from "svelte";
  import { toast } from "svelte-sonner";
  import {
    browserClient,
    classifyBackupFailure,
    disableStorageConfig,
    rotateStorageCredentials,
    setStorageConfig,
    setStorageLimit,
    workspace,
    type StorageConfigState,
    type StorageSummaryResponse,
  } from "#lib/api/index.ts";
  import ConfirmDialog from "#lib/components/confirm/ConfirmDialog.svelte";
  import * as Alert from "#lib/components/ui/alert/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import * as Card from "#lib/components/ui/card/index.ts";
  import { Checkbox } from "#lib/components/ui/checkbox/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import { Label } from "#lib/components/ui/label/index.ts";
  import * as Select from "#lib/components/ui/select/index.ts";
  import { can, type AccessContext } from "#lib/domain/access/can.ts";
  import {
    buildStorageConfigRequest,
    STORAGE_PROVIDER_RULES,
    type StorageProvider,
  } from "#lib/domain/backups/backup.ts";
  import { formatBytes } from "#lib/domain/format/quantity.ts";
  import { formatAbsolute } from "#lib/domain/format/time.ts";
  import { backupKeys } from "#lib/features/backups/keys.ts";
  import { m } from "#paraglide/messages.js";
  import { getLocale } from "#paraglide/runtime.js";

  let {
    workspaceId,
    role,
    guest,
    impersonating,
    storage,
    summary,
  }: {
    workspaceId: string;
    role: string | null | undefined;
    guest: boolean;
    impersonating: boolean;
    storage: StorageConfigState;
    summary: StorageSummaryResponse | null;
  } = $props();

  const id = $props.id();
  const queryClient = useQueryClient();
  const locale = $derived(getLocale());
  const scope = $derived(workspace(workspaceId));

  const adminAccess = $derived(
    can("backups.admin", {
      role,
      guest,
      impersonating,
    } satisfies AccessContext)
  );
  const canEdit = $derived(adminAccess.allowed);

  const PROVIDER_LABELS = {
    aws: m.storage_provider_aws,
    r2: m.storage_provider_r2,
    b2: m.storage_provider_b2,
    minio: m.storage_provider_minio,
    wasabi: m.storage_provider_wasabi,
    self_hosted: m.storage_provider_self_hosted,
  } satisfies Record<StorageProvider, () => string>;

  const PROVIDERS: readonly StorageProvider[] = [
    "aws",
    "r2",
    "b2",
    "minio",
    "wasabi",
    "self_hosted",
  ];

  const initialStorage = untrack(() => storage);
  // Form state preserves user edits across validation errors (C14).
  let provider = $state<StorageProvider>(initialStorage.current_storage?.provider ?? "aws");
  let bucket = $state(initialStorage.current_storage?.bucket ?? "");
  let region = $state(initialStorage.current_storage?.region ?? "");
  let accountId = $state("");
  let endpoint = $state(initialStorage.current_storage?.endpoint ?? "");
  let accessKeyId = $state("");
  let secretAccessKey = $state("");
  let forcePathStyle = $state(initialStorage.current_storage?.force_path_style ?? false);
  let verifySsl = $state(initialStorage.current_storage?.verify_ssl ?? true);

  let capGb = $state(
    initialStorage.storage_limit_bytes
      ? (() => {
          const gb = initialStorage.storage_limit_bytes / 1024 ** 3;
          return Number.isInteger(gb) ? String(gb) : gb.toFixed(2).replace(/\.?0+$/, "");
        })()
      : ""
  );
  let rotateAccessKey = $state("");
  let rotateSecretKey = $state("");

  let savingConfig = $state(false);
  let savingCap = $state(false);
  let rotating = $state(false);
  let configError = $state<string | null>(null);
  let capError = $state<string | null>(null);
  let rotateError = $state<string | null>(null);
  let disableError = $state<string | null>(null);
  let disableOpen = $state(false);

  const rules = $derived(STORAGE_PROVIDER_RULES[provider]);

  function onProviderChange(next: string) {
    if (!(next in STORAGE_PROVIDER_RULES)) return;
    const p = next as StorageProvider;
    provider = p;
    const nextRules = STORAGE_PROVIDER_RULES[p];
    forcePathStyle = nextRules.defaultForcePathStyle;
    if (!nextRules.allowSkipVerifySsl) verifySsl = true;
    configError = null;
  }

  async function refreshStorageQueries() {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: backupKeys.storage(scope) }),
      queryClient.invalidateQueries({ queryKey: backupKeys.storageSummary(scope) }),
    ]);
  }

  async function saveConfiguration(event: SubmitEvent) {
    event.preventDefault();
    if (savingConfig || !canEdit) return;
    configError = null;

    if (!bucket.trim() || !accessKeyId.trim() || !secretAccessKey) {
      configError = `${m.storage_bucket()}, ${m.storage_access_key_id()}, and ${m.storage_secret_access_key()} are required.`;
      return;
    }
    if (rules.regionMode === "required" && !region.trim()) {
      configError = `${m.storage_region()} is required.`;
      return;
    }
    if (rules.accountIdRequired && !accountId.trim()) {
      configError = `${m.storage_account_id()} is required.`;
      return;
    }
    if (rules.endpointMode === "required" && !endpoint.trim()) {
      configError = `${m.storage_endpoint()} is required.`;
      return;
    }

    savingConfig = true;
    try {
      const body = buildStorageConfigRequest({
        provider,
        bucket,
        accessKeyId,
        secretAccessKey,
        region,
        accountId,
        endpoint,
        forcePathStyle,
        verifySsl,
      });
      await setStorageConfig(browserClient(scope), body);
      accessKeyId = "";
      secretAccessKey = "";
      toast.success(m.storage_save_config());
      await refreshStorageQueries();
    } catch (failure) {
      configError = classifyBackupFailure(failure).message;
    } finally {
      savingConfig = false;
    }
  }

  async function saveCap(event: SubmitEvent) {
    event.preventDefault();
    if (savingCap || !canEdit) return;
    capError = null;
    const trimmed = capGb.trim();
    let limitBytes: number | null = null;
    if (trimmed !== "") {
      const num = Number(trimmed);
      if (!Number.isFinite(num) || num <= 0) {
        capError = "Enter a positive number of GB or leave blank.";
        return;
      }
      limitBytes = Math.round(num * 1024 ** 3);
    }
    savingCap = true;
    try {
      await setStorageLimit(browserClient(scope), { storage_limit_bytes: limitBytes });
      toast.success(m.storage_external_cap_save());
      await refreshStorageQueries();
    } catch (failure) {
      capError = classifyBackupFailure(failure).message;
    } finally {
      savingCap = false;
    }
  }

  async function clearCap() {
    if (savingCap || !canEdit) return;
    capError = null;
    savingCap = true;
    try {
      await setStorageLimit(browserClient(scope), { storage_limit_bytes: null });
      capGb = "";
      toast.success(m.storage_external_cap_clear());
      await refreshStorageQueries();
    } catch (failure) {
      capError = classifyBackupFailure(failure).message;
    } finally {
      savingCap = false;
    }
  }

  async function submitRotation(event: SubmitEvent) {
    event.preventDefault();
    if (rotating || !canEdit) return;
    rotateError = null;
    if (!rotateAccessKey.trim() || !rotateSecretKey) {
      rotateError = `${m.storage_access_key_id()} and ${m.storage_secret_access_key()} are required.`;
      return;
    }
    rotating = true;
    try {
      await rotateStorageCredentials(browserClient(scope), {
        access_key_id: rotateAccessKey.trim(),
        secret_access_key: rotateSecretKey,
      });
      rotateAccessKey = "";
      rotateSecretKey = "";
      toast.success(m.storage_rotate_credentials());
      await refreshStorageQueries();
    } catch (failure) {
      rotateError = classifyBackupFailure(failure).message;
    } finally {
      rotating = false;
    }
  }

  async function confirmDisable(signal: AbortSignal) {
    disableError = null;
    try {
      await disableStorageConfig(browserClient(scope), signal);
      toast.success(m.storage_disable());
      await refreshStorageQueries();
    } catch (failure) {
      disableError = classifyBackupFailure(failure).message;
      throw failure;
    }
  }
</script>

<div class="flex flex-col gap-6" data-testid="storage-settings-view">
  {#if summary}
    <div class="grid gap-4 sm:grid-cols-2">
      <Card.Root>
        <Card.Header>
          <Card.Title class="flex items-center gap-2 text-base">
            <HardDriveIcon class="size-4 text-text-secondary" aria-hidden="true" />
            {m.storage_managed_pool()}
          </Card.Title>
        </Card.Header>
        <Card.Content class="flex flex-col gap-1 text-sm">
          <p class="text-xl font-semibold tabular-nums">
            {formatBytes(summary.calyphant.total_bytes, locale) ?? "0 B"}
          </p>
          <p class="text-text-secondary">
            {summary.calyphant.backup_count} backups
            {#if summary.calyphant.newest}
              · {formatAbsolute(summary.calyphant.newest, undefined, locale)}
            {/if}
          </p>
        </Card.Content>
      </Card.Root>

      <Card.Root>
        <Card.Header>
          <Card.Title class="flex items-center gap-2 text-base">
            <HardDriveIcon class="size-4 text-text-secondary" aria-hidden="true" />
            {m.storage_external_pool()}
          </Card.Title>
        </Card.Header>
        <Card.Content class="flex flex-col gap-1 text-sm">
          <p class="text-xl font-semibold tabular-nums">
            {formatBytes(summary.external.total_bytes, locale) ?? "0 B"}
          </p>
          <p class="text-text-secondary">
            {summary.external.backup_count} backups
            {#if summary.storage_limit_bytes}
              · cap {formatBytes(summary.storage_limit_bytes, locale)}
            {/if}
          </p>
          {#if summary.over_limit}
            <p class="text-xs font-medium text-error" role="status">
              External storage cap reached.
            </p>
          {/if}
        </Card.Content>
      </Card.Root>
    </div>
  {/if}

  {#if storage.enabled && storage.current_storage}
    <Alert.Root data-testid="storage-connected-banner">
      <CheckCircle2Icon class="size-4 text-success" aria-hidden="true" />
      <Alert.Title>
        {m.storage_connected_title({
          provider: PROVIDER_LABELS[storage.current_storage.provider](),
          bucket: storage.current_storage.bucket,
        })}
      </Alert.Title>
      <Alert.Description class="flex flex-col gap-2">
        {#if storage.current_storage.endpoint}
          <p class="font-mono text-xs" data-testid="storage-connected-endpoint">
            {storage.current_storage.endpoint}
          </p>
        {/if}
        {#if !storage.current_storage.verify_ssl}
          <p class="text-xs text-warning" data-testid="storage-ssl-warning">
            {m.storage_verify_ssl_warning()}
          </p>
        {/if}
        {#if storage.current_storage.capabilities?.download_must_proxy_through_backend}
          <p class="text-xs text-warning" data-testid="storage-proxy-warning">
            {m.storage_proxy_warning()}
          </p>
        {/if}
      </Alert.Description>
    </Alert.Root>
  {/if}

  <Card.Root>
    <Card.Header>
      <Card.Title class="text-base">{m.storage_save_config()}</Card.Title>
      {#if storage.enabled}
        <Card.Description>{m.storage_relocate_warning()}</Card.Description>
      {/if}
    </Card.Header>
    <Card.Content>
      <form class="flex flex-col gap-4" onsubmit={saveConfiguration}>
        {#if configError}
          <Alert.Root variant="destructive" data-testid="storage-config-error">
            <AlertTriangleIcon class="size-4" aria-hidden="true" />
            <Alert.Description>{configError}</Alert.Description>
          </Alert.Root>
        {/if}

        <div class="grid gap-4 sm:grid-cols-2">
          <div class="flex flex-col gap-1.5">
            <Label for="{id}-provider">{m.storage_provider()}</Label>
            <Select.Root
              type="single"
              value={provider}
              disabled={!canEdit || savingConfig}
              onValueChange={onProviderChange}
            >
              <Select.Trigger id="{id}-provider" class="w-full" data-testid="storage-provider">
                {PROVIDER_LABELS[provider]()}
              </Select.Trigger>
              <Select.Content>
                {#each PROVIDERS as item (item)}
                  <Select.Item value={item} label={PROVIDER_LABELS[item]()}>
                    {PROVIDER_LABELS[item]()}
                  </Select.Item>
                {/each}
              </Select.Content>
            </Select.Root>
          </div>

          <div class="flex flex-col gap-1.5">
            <Label for="{id}-bucket">{m.storage_bucket()}</Label>
            <Input
              id="{id}-bucket"
              bind:value={bucket}
              disabled={!canEdit || savingConfig}
              required
              data-testid="storage-bucket"
            />
          </div>

          {#if rules.regionMode !== "ignored"}
            <div class="flex flex-col gap-1.5">
              <Label for="{id}-region">{m.storage_region()}</Label>
              <Input
                id="{id}-region"
                bind:value={region}
                placeholder={rules.regionMode === "optional" ? "auto" : "us-east-1"}
                disabled={!canEdit || savingConfig}
                required={rules.regionMode === "required"}
                data-testid="storage-region"
              />
            </div>
          {/if}

          {#if rules.accountIdRequired}
            <div class="flex flex-col gap-1.5">
              <Label for="{id}-account">{m.storage_account_id()}</Label>
              <Input
                id="{id}-account"
                bind:value={accountId}
                disabled={!canEdit || savingConfig}
                required
                data-testid="storage-account-id"
              />
            </div>
          {/if}

          {#if rules.endpointMode === "required"}
            <div class="flex flex-col gap-1.5 sm:col-span-2">
              <Label for="{id}-endpoint">{m.storage_endpoint()}</Label>
              <Input
                id="{id}-endpoint"
                type="url"
                bind:value={endpoint}
                placeholder="https://s3.example.com"
                disabled={!canEdit || savingConfig}
                required
                data-testid="storage-endpoint"
              />
            </div>
          {/if}

          <div class="flex flex-col gap-1.5">
            <Label for="{id}-access-key">{m.storage_access_key_id()}</Label>
            <Input
              id="{id}-access-key"
              bind:value={accessKeyId}
              autocomplete="off"
              disabled={!canEdit || savingConfig}
              required
              data-testid="storage-access-key"
            />
          </div>

          <div class="flex flex-col gap-1.5">
            <Label for="{id}-secret-key">{m.storage_secret_access_key()}</Label>
            <Input
              id="{id}-secret-key"
              type="password"
              bind:value={secretAccessKey}
              autocomplete="new-password"
              disabled={!canEdit || savingConfig}
              required
              data-testid="storage-secret-key"
            />
          </div>
        </div>

        <div class="flex flex-col gap-2">
          <label class="flex items-center gap-2 text-sm">
            <Checkbox
              bind:checked={forcePathStyle}
              disabled={!canEdit || savingConfig}
              data-testid="storage-path-style"
            />
            {m.storage_force_path_style()}
          </label>

          {#if rules.allowSkipVerifySsl}
            <label class="flex items-center gap-2 text-sm">
              <Checkbox
                bind:checked={verifySsl}
                disabled={!canEdit || savingConfig}
                data-testid="storage-verify-ssl"
              />
              {m.storage_verify_ssl()}
            </label>
            {#if !verifySsl}
              <p class="text-xs text-warning">{m.storage_verify_ssl_warning()}</p>
            {/if}
          {/if}
        </div>

        <div class="flex flex-wrap items-center gap-2">
          <Button type="submit" disabled={!canEdit || savingConfig} data-testid="storage-save-btn">
            {#if savingConfig}
              <LoaderCircleIcon class="size-4 animate-spin" aria-hidden="true" />
            {/if}
            {m.storage_save_config()}
          </Button>
        </div>
      </form>
    </Card.Content>
  </Card.Root>

  {#if storage.enabled && storage.current_storage}
    <div class="grid gap-4 sm:grid-cols-2">
      <Card.Root>
        <Card.Header>
          <Card.Title class="text-base">{m.storage_rotate_credentials()}</Card.Title>
        </Card.Header>
        <Card.Content>
          <form class="flex flex-col gap-3" onsubmit={submitRotation}>
            {#if rotateError}
              <p class="text-sm text-error" role="alert">{rotateError}</p>
            {/if}
            <div class="flex flex-col gap-1.5">
              <Label for="{id}-rot-ak">{m.storage_access_key_id()}</Label>
              <Input
                id="{id}-rot-ak"
                bind:value={rotateAccessKey}
                autocomplete="off"
                disabled={!canEdit || rotating}
              />
            </div>
            <div class="flex flex-col gap-1.5">
              <Label for="{id}-rot-sk">{m.storage_secret_access_key()}</Label>
              <Input
                id="{id}-rot-sk"
                type="password"
                bind:value={rotateSecretKey}
                autocomplete="new-password"
                disabled={!canEdit || rotating}
              />
            </div>
            <div>
              <Button
                type="submit"
                variant="outline"
                disabled={!canEdit || rotating}
                data-testid="storage-rotate-btn"
              >
                <RotateCwIcon class="size-4" aria-hidden="true" />
                {m.storage_rotate_credentials()}
              </Button>
            </div>
          </form>
        </Card.Content>
      </Card.Root>

      <Card.Root>
        <Card.Header>
          <Card.Title class="text-base">{m.storage_external_cap_label()}</Card.Title>
          <Card.Description>{m.storage_external_cap_hint()}</Card.Description>
        </Card.Header>
        <Card.Content class="flex flex-col gap-4">
          <form class="flex flex-col gap-3" onsubmit={saveCap}>
            {#if capError}
              <p class="text-sm text-error" role="alert">{capError}</p>
            {/if}
            <div class="flex items-center gap-2">
              <Input
                id="{id}-cap"
                type="number"
                min="0.01"
                step="any"
                bind:value={capGb}
                aria-label={m.storage_external_cap_label()}
                disabled={!canEdit || savingCap}
                data-testid="storage-cap-input"
              />
              <Button type="submit" variant="outline" disabled={!canEdit || savingCap}>
                {m.storage_external_cap_save()}
              </Button>
              <Button
                type="button"
                variant="ghost"
                disabled={!canEdit || savingCap || !storage.storage_limit_bytes}
                onclick={clearCap}
              >
                {m.storage_external_cap_clear()}
              </Button>
            </div>
          </form>

          <div class="border-t pt-3">
            <Button
              type="button"
              variant="destructive"
              disabled={!canEdit}
              onclick={() => (disableOpen = true)}
              data-testid="storage-disable-btn"
            >
              <Trash2Icon class="size-4" aria-hidden="true" />
              {m.storage_disable()}
            </Button>
          </div>
        </Card.Content>
      </Card.Root>
    </div>
  {/if}
</div>

<ConfirmDialog
  bind:open={disableOpen}
  title={m.storage_disable()}
  target={storage.current_storage?.bucket ?? "BYO-S3"}
  consequence={m.storage_disable_confirm()}
  confirmLabel={m.storage_disable()}
  destructive={true}
  onConfirm={confirmDisable}
>
  {#if disableError}
    <p class="text-sm text-error" role="alert">{disableError}</p>
  {/if}
</ConfirmDialog>
