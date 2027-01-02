<script lang="ts">
  import AlertTriangleIcon from "@lucide/svelte/icons/alert-triangle";
  import CheckCircle2Icon from "@lucide/svelte/icons/check-circle-2";
  import InfoIcon from "@lucide/svelte/icons/info";
  import LoaderCircleIcon from "@lucide/svelte/icons/loader-circle";
  import { toast } from "svelte-sonner";
  import {
    browserClient,
    classifyMonitoringFailure,
    executeFindingAction,
    previewFindingActions,
    workspace,
    type ActionExecuteResponse,
    type ActionRisk,
    type RemediationAction,
    type RiskLevel,
  } from "#lib/api/index.ts";
  import RiskBadge from "#lib/components/badges/RiskBadge.svelte";
  import CodeView from "#lib/components/code/CodeView.svelte";
  import * as Alert from "#lib/components/ui/alert/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { Checkbox } from "#lib/components/ui/checkbox/index.ts";
  import * as Dialog from "#lib/components/ui/dialog/index.ts";
  import type { Access } from "#lib/domain/access/can.ts";
  import { m } from "#paraglide/messages.js";

  type PreviewStatus = "idle" | "loading" | "ready" | "missing" | "error";

  const ACTION_RISK_BADGE = {
    low: "safe",
    medium: "risky",
    high: "destructive",
  } as const satisfies Record<ActionRisk, RiskLevel>;

  function mapActionRisk(risk: ActionRisk | string | null | undefined): RiskLevel {
    if (risk && Object.hasOwn(ACTION_RISK_BADGE, risk)) {
      return ACTION_RISK_BADGE[risk as ActionRisk];
    }
    return "destructive";
  }

  function nonNullVerification(
    verification: ActionExecuteResponse["verification"]
  ): Record<string, unknown> | null {
    if (!verification) return null;
    const entries = Object.entries(verification).filter(
      ([, value]) => value !== null && value !== undefined
    );
    return entries.length > 0 ? Object.fromEntries(entries) : null;
  }

  let {
    open = $bindable(false),
    workspaceId,
    connectionId,
    metric,
    action,
    canExecute,
    executeAccess,
    onExecuted,
  }: {
    open?: boolean;
    workspaceId: string;
    connectionId: string;
    metric: string;
    action: RemediationAction;
    canExecute: boolean;
    executeAccess?: Access;
    onExecuted?: () => void;
  } = $props();

  const scope = $derived(workspace(workspaceId));
  const effectiveCanExecute = $derived(executeAccess ? executeAccess.allowed : canExecute);
  const executeBlocker = $derived(
    executeAccess && !executeAccess.allowed ? executeAccess.blocker : null
  );

  let previewed = $state<RemediationAction | null>(null);
  let previewStatus = $state<PreviewStatus>("idle");
  let previewError = $state<string | null>(null);
  let previewReload = $state(0);
  let confirmed = $state(false);
  let executing = $state(false);
  let errorText = $state<string | null>(null);
  let executionResult = $state<ActionExecuteResponse | null>(null);
  let idempotencyKey = $state<string>(crypto.randomUUID());
  let execController: AbortController | null = null;

  const activeAction = $derived(previewed ?? action);
  const verificationDetail = $derived(
    executionResult ? nonNullVerification(executionResult.verification) : null
  );
  const needsConfirm = $derived(
    activeAction.requires_confirm ||
      activeAction.risk === "high" ||
      activeAction.risk === "medium" ||
      activeAction.restart_required
  );

  $effect(() => {
    if (!open) return;
    // Track action.kind, metric, and previewReload so reopening, switching actions, or retrying fetches a fresh preview.
    const currentMetric = metric;
    const currentKind = action.kind;
    void previewReload;
    previewed = null;
    previewError = null;
    previewStatus = "loading";
    confirmed = false;
    errorText = null;
    executionResult = null;
    idempotencyKey = crypto.randomUUID();

    let cancelled = false;
    const controller = new AbortController();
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
        if (match) {
          previewed = match;
          previewStatus = "ready";
        } else {
          previewed = null;
          previewStatus = "missing";
        }
      })
      .catch((failure) => {
        if (cancelled || controller.signal.aborted) return;
        previewError = classifyMonitoringFailure(failure).message;
        previewStatus = "error";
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

  function retryPreview() {
    if (previewStatus === "loading") return;
    previewReload += 1;
  }

  function onOpenChange(next: boolean) {
    // Keep the dialog locked while an execution mutation is in flight (C25).
    if (!next && executing) return;
    open = next;
  }

  async function execute() {
    if (
      executing ||
      previewStatus !== "ready" ||
      !effectiveCanExecute ||
      (needsConfirm && !confirmed)
    ) {
      return;
    }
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
      if (res.executed) {
        toast.success(activeAction.title);
      } else {
        toast.info(res.result ?? m.monitoring_action_unexecuted());
      }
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
  <Dialog.Content
    class="sm:max-w-lg"
    showCloseButton={!executing}
    onEscapeKeydown={(event) => {
      if (executing) event.preventDefault();
    }}
    onInteractOutside={(event) => {
      if (executing) event.preventDefault();
    }}
    data-testid="finding-action-modal"
  >
    <Dialog.Header>
      <Dialog.Title>{activeAction.title}</Dialog.Title>
      <Dialog.Description class="flex items-center gap-2 pt-1">
        <span class="font-mono text-xs">{activeAction.kind}</span>
        <RiskBadge level={mapActionRisk(activeAction.risk)} />
      </Dialog.Description>
    </Dialog.Header>

    <div class="flex flex-col gap-3">
      {#if executing}
        <Alert.Root role="status" data-testid="finding-action-executing-notice">
          <LoaderCircleIcon class="size-4 animate-spin" aria-hidden="true" />
          <Alert.Description class="text-xs">{m.confirm_cannot_stop()}</Alert.Description>
        </Alert.Root>
      {/if}

      {#if previewStatus === "loading"}
        <p class="flex items-center gap-2 text-xs text-text-secondary">
          <LoaderCircleIcon class="size-3.5 animate-spin" aria-hidden="true" />
          Loading preview...
        </p>
      {:else if previewStatus === "missing" || previewStatus === "error"}
        <Alert.Root variant="destructive" data-testid="finding-action-preview-unavailable">
          <AlertTriangleIcon class="size-4" aria-hidden="true" />
          <Alert.Description class="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span>
              {m.monitoring_action_preview_unavailable()}
              {#if previewError}
                ({previewError})
              {/if}
            </span>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onclick={retryPreview}
              data-testid="finding-action-preview-retry-btn"
            >
              {m.state_retry()}
            </Button>
          </Alert.Description>
        </Alert.Root>
      {/if}

      {#if executeBlocker}
        <Alert.Root data-testid="finding-action-blocker">
          <InfoIcon class="size-4" aria-hidden="true" />
          <Alert.Title>{executeBlocker.label}</Alert.Title>
          {#if executeBlocker.message}
            <Alert.Description class="text-xs">{executeBlocker.message}</Alert.Description>
          {/if}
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
          {#if executionResult.executed}
            <CheckCircle2Icon class="size-4 text-success" aria-hidden="true" />
            <Alert.Title>{executionResult.result ?? "Action executed"}</Alert.Title>
          {:else}
            <InfoIcon class="size-4 text-info" aria-hidden="true" />
            <Alert.Title>
              {executionResult.result ?? m.monitoring_action_unexecuted()}
            </Alert.Title>
          {/if}
          {#if verificationDetail}
            <Alert.Description class="font-mono text-xs">
              {m.monitoring_action_verified({
                detail: JSON.stringify(verificationDetail),
              })}
            </Alert.Description>
          {/if}
        </Alert.Root>
      {:else if needsConfirm && effectiveCanExecute && previewStatus === "ready"}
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
      {#if !executionResult && activeAction.automatable && effectiveCanExecute}
        <Button
          type="button"
          disabled={executing || previewStatus !== "ready" || (needsConfirm && !confirmed)}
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
