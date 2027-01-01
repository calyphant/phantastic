<script lang="ts">
  import AlertTriangleIcon from "@lucide/svelte/icons/alert-triangle";
  import CheckCircle2Icon from "@lucide/svelte/icons/check-circle-2";
  import LoaderCircleIcon from "@lucide/svelte/icons/loader-circle";
  import { toast } from "svelte-sonner";
  import {
    browserClient,
    classifyMonitoringFailure,
    executeFindingAction,
    previewFindingActions,
    workspace,
    type ActionExecuteResponse,
    type RemediationAction,
  } from "#lib/api/index.ts";
  import RiskBadge from "#lib/components/badges/RiskBadge.svelte";
  import CodeView from "#lib/components/code/CodeView.svelte";
  import * as Alert from "#lib/components/ui/alert/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { Checkbox } from "#lib/components/ui/checkbox/index.ts";
  import * as Dialog from "#lib/components/ui/dialog/index.ts";
  import { m } from "#paraglide/messages.js";

  let {
    open = $bindable(false),
    workspaceId,
    connectionId,
    metric,
    action,
    canExecute,
    onExecuted,
  }: {
    open?: boolean;
    workspaceId: string;
    connectionId: string;
    metric: string;
    action: RemediationAction;
    canExecute: boolean;
    onExecuted?: () => void;
  } = $props();

  const scope = $derived(workspace(workspaceId));

  let previewed = $state<RemediationAction | null>(null);
  let loadingPreview = $state(false);
  let previewError = $state<string | null>(null);
  let confirmed = $state(false);
  let executing = $state(false);
  let errorText = $state<string | null>(null);
  let executionResult = $state<ActionExecuteResponse | null>(null);
  let idempotencyKey = $state<string>(crypto.randomUUID());
  let execController: AbortController | null = null;

  const activeAction = $derived(previewed ?? action);
  const needsConfirm = $derived(
    activeAction.requires_confirm ||
      activeAction.risk === "high" ||
      activeAction.risk === "medium" ||
      activeAction.restart_required
  );

  $effect(() => {
    if (!open) return;
    // Track action.kind and metric so reopening or switching actions clears stale preview state.
    const currentMetric = metric;
    const currentKind = action.kind;
    previewed = null;
    previewError = null;
    confirmed = false;
    errorText = null;
    executionResult = null;
    idempotencyKey = crypto.randomUUID();

    let cancelled = false;
    const controller = new AbortController();
    loadingPreview = true;
    void previewFindingActions(
      browserClient(scope),
      connectionId,
      currentMetric,
      undefined,
      controller.signal
    )
      .then((res) => {
        if (cancelled) return;
        const match = res.actions.find((a) => a.kind === currentKind);
        if (match) previewed = match;
      })
      .catch((failure) => {
        if (cancelled || controller.signal.aborted) return;
        previewError = classifyMonitoringFailure(failure).message;
      })
      .finally(() => {
        if (!cancelled) loadingPreview = false;
      });
    return () => {
      cancelled = true;
      controller.abort();
    };
  });

  $effect(() => {
    return () => {
      execController?.abort();
    };
  });

  function onOpenChange(next: boolean) {
    // Keep the dialog locked while an execution mutation is in flight (C25).
    if (!next && executing) return;
    open = next;
  }

  async function execute() {
    if (executing || loadingPreview || !canExecute || (needsConfirm && !confirmed)) return;
    executing = true;
    errorText = null;
    const controller = new AbortController();
    execController = controller;
    try {
      const res = await executeFindingAction(
        browserClient(scope),
        connectionId,
        metric,
        {
          action_kind: activeAction.kind,
          confirm: needsConfirm ? confirmed : false,
          idempotency_key: idempotencyKey,
        },
        undefined,
        controller.signal
      );
      if (controller.signal.aborted) return;
      executionResult = res;
      toast.success(activeAction.title);
      onExecuted?.();
    } catch (failure) {
      if (controller.signal.aborted) return;
      errorText = classifyMonitoringFailure(failure).message;
    } finally {
      if (execController === controller) execController = null;
      executing = false;
    }
  }
</script>

<Dialog.Root {open} {onOpenChange}>
  <Dialog.Content class="sm:max-w-lg" data-testid="finding-action-modal">
    <Dialog.Header>
      <Dialog.Title>{activeAction.title}</Dialog.Title>
      <Dialog.Description class="flex items-center gap-2 pt-1">
        <span class="font-mono text-xs">{activeAction.kind}</span>
        <RiskBadge
          level={activeAction.risk === "high"
            ? "destructive"
            : activeAction.risk === "medium"
              ? "risky"
              : "safe"}
        />
      </Dialog.Description>
    </Dialog.Header>

    <div class="flex flex-col gap-3">
      {#if loadingPreview}
        <p class="flex items-center gap-2 text-xs text-text-secondary">
          <LoaderCircleIcon class="size-3.5 animate-spin" aria-hidden="true" />
          Loading preview...
        </p>
      {/if}

      {#if previewError}
        <Alert.Root data-testid="finding-action-preview-warning">
          <AlertTriangleIcon class="size-4 text-warning" aria-hidden="true" />
          <Alert.Description class="text-xs">
            Preview refresh failed ({previewError}). Showing finding metadata.
          </Alert.Description>
        </Alert.Root>
      {/if}

      {#if activeAction.restart_required}
        <Alert.Root>
          <AlertTriangleIcon class="size-4 text-warning" aria-hidden="true" />
          <Alert.Description class="text-xs">
            {m.monitoring_action_restart_warning()}
          </Alert.Description>
        </Alert.Root>
      {/if}

      {#if activeAction.sql_preview}
        <CodeView code={activeAction.sql_preview} label="Remediation SQL preview" />
      {/if}

      {#if activeAction.rollback_sql}
        <div class="flex flex-col gap-1">
          <span class="text-xs font-medium text-text-secondary">Rollback SQL</span>
          <CodeView code={activeAction.rollback_sql} label="Rollback SQL" />
        </div>
      {/if}

      {#if errorText}
        <Alert.Root variant="destructive" data-testid="finding-action-error">
          <AlertTriangleIcon class="size-4" aria-hidden="true" />
          <Alert.Description>{errorText}</Alert.Description>
        </Alert.Root>
      {/if}

      {#if executionResult}
        <Alert.Root data-testid="finding-action-result">
          <CheckCircle2Icon class="size-4 text-success" aria-hidden="true" />
          <Alert.Title>{executionResult.result ?? "Action executed"}</Alert.Title>
          {#if executionResult.verification}
            <Alert.Description class="font-mono text-xs">
              {m.monitoring_action_verified({
                detail: JSON.stringify(executionResult.verification),
              })}
            </Alert.Description>
          {/if}
        </Alert.Root>
      {:else if needsConfirm && canExecute}
        <label class="flex items-center gap-2 text-sm">
          <Checkbox
            bind:checked={confirmed}
            disabled={executing}
            data-testid="action-confirm-checkbox"
          />
          {m.monitoring_action_confirm()}
        </label>
      {/if}
    </div>

    <Dialog.Footer>
      <Button
        type="button"
        variant="outline"
        disabled={executing}
        onclick={() => onOpenChange(false)}
      >
        {m.confirm_cancel()}
      </Button>
      {#if !executionResult && activeAction.automatable && canExecute}
        <Button
          type="button"
          disabled={executing || loadingPreview || (needsConfirm && !confirmed)}
          onclick={execute}
          data-testid="finding-action-execute-btn"
        >
          {#if executing}
            <LoaderCircleIcon class="size-4 animate-spin" aria-hidden="true" />
          {/if}
          {m.monitoring_action_execute()}
        </Button>
      {/if}
    </Dialog.Footer>
  </Dialog.Content>
</Dialog.Root>
