<script lang="ts">
  import { createQuery } from "@tanstack/svelte-query";
  import { goto } from "$app/navigation";
  import { page } from "$app/state";
  import AlertTriangleIcon from "@lucide/svelte/icons/alert-triangle";
  import CheckCircle2Icon from "@lucide/svelte/icons/check-circle-2";
  import DownloadIcon from "@lucide/svelte/icons/download";
  import LoaderCircleIcon from "@lucide/svelte/icons/loader-circle";
  import PlayIcon from "@lucide/svelte/icons/play";
  import RefreshCwIcon from "@lucide/svelte/icons/refresh-cw";
  import ShieldAlertIcon from "@lucide/svelte/icons/shield-alert";
  import { untrack } from "svelte";
  import { toast } from "svelte-sonner";
  import {
    abortRestoreSession,
    acknowledgeRestoreSnapshot,
    browserClient,
    classifyBackupFailure,
    createRestoreSession,
    downloadBackup,
    getRestoreJobStatus,
    getRestoreProposal,
    getRestoreProposalSql,
    getRestoreSession,
    getSchemaEpochs,
    listBackups,
    preflightRestoreSession,
    recreateRestoreTables,
    simulateRestoreRewind,
    stageRestoreSnapshot,
    startRestoreSession,
    workspace,
    type BackupDetailResponse,
    type BackupDownloadLink,
    type BackupFailure,
    type ConnectionResponse,
    type GovernancePolicyResponse,
    type RecreateTablesResponse,
    type RestoreExecutionRequest,
    type RestoreJobResponse,
    type RestoreProposalAction,
    type RestoreProposalResponse,
    type RestoreSessionResponse,
    type RewindSimulationResponse,
    type SchemaChangeApplyResponse,
    type SqlPreviewResponse,
  } from "#lib/api/index.ts";
  import RiskBadge from "#lib/components/badges/RiskBadge.svelte";
  import StatusBadge from "#lib/components/badges/StatusBadge.svelte";
  import CodeView from "#lib/components/code/CodeView.svelte";
  import ConfirmDialog from "#lib/components/confirm/ConfirmDialog.svelte";
  import Countdown from "#lib/components/countdown/Countdown.svelte";
  import PageHeader from "#lib/components/page/PageHeader.svelte";
  import * as Alert from "#lib/components/ui/alert/index.ts";
  import { Badge } from "#lib/components/ui/badge/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import * as Card from "#lib/components/ui/card/index.ts";
  import { Checkbox } from "#lib/components/ui/checkbox/index.ts";
  import * as RadioGroup from "#lib/components/ui/radio-group/index.ts";
  import * as Tabs from "#lib/components/ui/tabs/index.ts";
  import { can, connectionAccess, type AccessContext } from "#lib/domain/access/can.ts";
  import {
    findStagedSnapshot,
    hashBlobSha256,
    isRestoreSessionTerminal,
    PRE_RESTORE_SNAPSHOT_TTL_MS,
  } from "#lib/domain/backups/backup.ts";
  import { schemaKeys } from "#lib/features/schema/keys.ts";
  import { SchemaChangeFlow } from "#lib/features/schema-change/flow.svelte.ts";
  import SchemaChangePanel from "#lib/features/schema-change/SchemaChangePanel.svelte";
  import { subscribe } from "#lib/features/realtime/dispatch.ts";
  import { pathOf } from "#lib/features/shell/routes.ts";
  import { m } from "#paraglide/messages.js";

  const POLL_MAX_TICKS = 60;

  let {
    workspaceId,
    connection,
    backup,
    initialProposal,
    initialSession,
    policy,
    initialSchemaEpoch = null,
    role,
    guest,
    impersonating,
  }: {
    workspaceId: string;
    connection: ConnectionResponse;
    backup: BackupDetailResponse;
    initialProposal: RestoreProposalResponse | null;
    initialSession: RestoreSessionResponse | null;
    policy: GovernancePolicyResponse | null;
    initialSchemaEpoch?: number | null;
    role: string | null | undefined;
    guest: boolean;
    impersonating: boolean;
  } = $props();

  const scope = $derived(workspace(workspaceId));
  const connAccess = $derived(connectionAccess(connection));
  const ctx = $derived<AccessContext>({
    role,
    guest,
    impersonating,
    connection: connAccess,
  });
  const restoreAccess = $derived(can("restore.run", ctx));
  const rewindAccess = $derived(can("restore.rewind", ctx));
  const adminAccess = $derived(can("backups.admin", ctx));

  let proposal = $state<RestoreProposalResponse | null>(untrack(() => initialProposal));
  let proposalTab = $state<"summary" | "sql">("summary");
  let proposalSql = $state<string | null>(null);
  let loadingSql = $state(false);

  let session = $state<RestoreSessionResponse | null>(untrack(() => initialSession));
  let strategy = $state<RestoreProposalAction["action"]>(
    untrack(() => initialSession?.strategy ?? "handpick")
  );
  let conflictStrategy = $state<NonNullable<RestoreExecutionRequest["conflict_strategy"]>>("skip");
  // Stable key per session-create attempt so double-clicks/retries stay idempotent (C49).
  let sessionIdempotencyKey = $state(crypto.randomUUID());
  let selectedTables = $state<string[]>(
    untrack(() =>
      initialSession?.choices?.selected_tables?.length
        ? [...initialSession.choices.selected_tables]
        : initialProposal?.schema_delta.summary.changed_tables
          ? [...initialProposal.schema_delta.summary.changed_tables]
          : []
    )
  );
  const proposalTables = $derived.by(() => {
    const summary = proposal?.schema_delta.summary;
    if (!summary) return [] as string[];
    return Array.from(
      new Set([
        ...(summary.changed_tables ?? []),
        ...(summary.added_tables ?? []),
        ...(summary.unchanged_tables ?? []),
      ])
    );
  });

  const hasReconcileInputRequired = $derived(
    Boolean(
      proposal?.schema_delta.operations.some(
        (op) => op.requires_input && op.requires_input.length > 0
      )
    )
  );
  const reconcileInputBlocksStart = $derived(
    session !== null && session.strategy !== "rewind_then_restore" && hasReconcileInputRequired
  );

  let preflightJob = $state<RestoreJobResponse | null>(null);
  let applyJob = $state<RestoreJobResponse | null>(null);
  let simulation = $state<RewindSimulationResponse | null>(null);

  let snapshotDownloaded = $state<{
    sha256: string;
    sizeBytes: number;
    downloadedAt: string;
  } | null>(null);
  let snapshotExpired = $state(false);

  let busy = $state(false);
  let refusal = $state<BackupFailure | null>(null);
  let missingLiveTables = $state<string[]>([]);
  let abortOpen = $state(false);
  let abortError = $state<string | null>(null);
  let pollController: AbortController | null = null;
  let stageController: AbortController | null = null;
  let readController: AbortController | null = null;

  const epochsQuery = createQuery(() => ({
    queryKey: schemaKeys.epochs(scope, connection.id, "public"),
    queryFn: ({ signal }: { signal: AbortSignal }) =>
      getSchemaEpochs(browserClient(scope), connection.id, "public", signal),
    initialData: initialSchemaEpoch != null ? { schema_epoch: initialSchemaEpoch } : undefined,
    enabled: missingLiveTables.length > 0,
  }));

  // SchemaChangeFlow adapter for `RESTORE_TABLE_MISSING_LIVE` -> `recreate-tables`.
  const recreateFlow = new SchemaChangeFlow<{ tables: string[] }>({
    draft: () => ({ tables: missingLiveTables }),
    send: async (body, signal) => {
      const response: RecreateTablesResponse = await recreateRestoreTables(
        browserClient(scope),
        connection.id,
        backup.id,
        {
          tables: body.tables,
          dry_run: body.dry_run,
          apply_mode: body.apply_mode === "queued" ? "background" : body.apply_mode,
          base_schema_epoch: body.base_schema_epoch,
          confirmed: body.confirmed,
          confirm_token: body.confirm_token,
        },
        signal
      );
      if (response.result) {
        return { ...response.result, dry_run: false } as SchemaChangeApplyResponse;
      }
      const answer: SqlPreviewResponse = {
        dry_run: true,
        sql: response.sql,
        risk_level: response.risk_level,
        risk_reasons: response.risk_reasons,
        error: null,
        status: null,
      };
      return answer;
    },
    epoch: () => epochsQuery.data?.schema_epoch ?? initialSchemaEpoch ?? null,
    epochRead: {
      failed: () => epochsQuery.isError,
      retry: () => void epochsQuery.refetch(),
    },
    access: () => (adminAccess.allowed ? restoreAccess : adminAccess),
    applyAccess: () => (adminAccess.allowed ? can("schema.apply", ctx) : adminAccess),
    policy: () => policy,
    securityChange: false,
    onStale: async () => {
      await epochsQuery.refetch();
    },
    onSettled: (settled) => {
      if (settled.status === "applied") {
        missingLiveTables = [];
        refusal = null;
        recreateFlow.close();
        toast.success(m.restore_recreate_tables());
      }
    },
  });

  function beginReadController(): AbortController {
    readController?.abort();
    const controller = new AbortController();
    readController = controller;
    return controller;
  }

  $effect(() => {
    const wsScope = { workspaceId, connectionId: connection.id };
    const off = subscribe("restore_session_progress", wsScope, (event) => {
      if (session && event.restore_session_id === session.id && event.state) {
        session = { ...session, state: event.state };
        if (isRestoreSessionTerminal(event.state) || event.state === "recovery_required") {
          void refreshSessionFromServer(session.id);
        }
      }
    });
    return () => {
      off();
      pollController?.abort();
      stageController?.abort();
      readController?.abort();
    };
  });

  function severityRiskLevel(
    severity: RestoreProposalAction["max_severity"]
  ): "normal" | "risky" | "destructive" | null {
    switch (severity) {
      case "safe":
        return "normal";
      case "lossy":
        return "risky";
      case "destructive":
        return "destructive";
      case null:
      case undefined:
        return null;
      default:
        return severity satisfies never;
    }
  }

  function strategyAccess(action: RestoreProposalAction["action"]) {
    if (action === "rewind_then_restore") return rewindAccess;
    if (action === "diff_and_reconcile") {
      const severity = proposal?.actions.find(
        (a) => a.action === "diff_and_reconcile"
      )?.max_severity;
      if ((severity === "lossy" || severity === "destructive") && !adminAccess.allowed) {
        return adminAccess;
      }
    }
    return restoreAccess;
  }

  function strategyAllowed(action: RestoreProposalAction["action"]): boolean {
    return strategyAccess(action).allowed;
  }

  function isStrategyBlocked(item: RestoreProposalAction): boolean {
    return item.status !== "ready" || !strategyAllowed(item.action);
  }

  function isStartStateAllowed(targetSession: RestoreSessionResponse): boolean {
    if (targetSession.state === "snapshot_downloaded" && snapshotExpired) return false;
    if (targetSession.strategy === "rewind_then_restore") {
      return (
        targetSession.state === "snapshot_downloaded" || targetSession.state === "needs_decision"
      );
    }
    return (
      targetSession.state === "preflighted" ||
      targetSession.state === "snapshot_downloaded" ||
      targetSession.state === "needs_decision"
    );
  }

  const sessionLocked = $derived(
    session !== null &&
      (isRestoreSessionTerminal(session.state) || session.state === "recovery_required")
  );

  const canStartRestore = $derived(
    session !== null &&
      !busy &&
      strategyAllowed(session.strategy) &&
      !sessionLocked &&
      isStartStateAllowed(session) &&
      !reconcileInputBlocksStart &&
      !(session.strategy === "handpick" && proposalTables.length > 0 && selectedTables.length === 0)
  );

  async function refreshSessionFromServer(sessionId: string, signal?: AbortSignal) {
    try {
      session = await getRestoreSession(browserClient(scope), sessionId, signal);
    } catch (failure) {
      if (signal?.aborted || (failure instanceof DOMException && failure.name === "AbortError")) {
        return;
      }
      refusal = classifyBackupFailure(failure);
    }
  }

  async function loadProposal() {
    if (busy) return;
    const controller = beginReadController();
    busy = true;
    refusal = null;
    try {
      const next = await getRestoreProposal(
        browserClient(scope),
        connection.id,
        backup.id,
        controller.signal
      );
      if (controller.signal.aborted) return;
      proposal = next;
      proposalSql = null;
      sessionIdempotencyKey = crypto.randomUUID();
      if (selectedTables.length === 0) {
        selectedTables = [...(next.schema_delta.summary.changed_tables ?? [])];
      }
    } catch (failure) {
      if (
        controller.signal.aborted ||
        (failure instanceof DOMException && failure.name === "AbortError")
      ) {
        return;
      }
      refusal = classifyBackupFailure(failure);
    } finally {
      if (readController === controller) readController = null;
      busy = false;
    }
  }

  async function switchProposalTab(next: string) {
    if (next !== "summary" && next !== "sql") return;
    proposalTab = next;
    if (next === "sql" && proposalSql === null && !loadingSql) {
      const controller = beginReadController();
      loadingSql = true;
      try {
        const sql = await getRestoreProposalSql(
          browserClient(scope),
          connection.id,
          backup.id,
          controller.signal
        );
        if (controller.signal.aborted) return;
        proposalSql = sql;
      } catch (failure) {
        if (
          controller.signal.aborted ||
          (failure instanceof DOMException && failure.name === "AbortError")
        ) {
          return;
        }
        refusal = classifyBackupFailure(failure);
      } finally {
        if (readController === controller) readController = null;
        loadingSql = false;
      }
    }
  }

  async function createSession() {
    if (busy || !proposal || !strategyAllowed(strategy)) return;
    busy = true;
    refusal = null;
    try {
      const created = await createRestoreSession(browserClient(scope), connection.id, backup.id, {
        strategy,
        proposal_fingerprint: proposal.schema_delta.fingerprint_sha256,
        idempotency_key: sessionIdempotencyKey,
      });
      session = created;
      sessionIdempotencyKey = crypto.randomUUID();
      const url = new URL(page.url.href);
      url.searchParams.set("session", created.id);
      // eslint-disable-next-line svelte/no-navigation-without-resolve -- preserving route URL query
      await goto(url.toString(), { replace: true, reset: false });
    } catch (failure) {
      refusal = classifyBackupFailure(failure);
    } finally {
      busy = false;
    }
  }

  function abortableSleep(ms: number, signal: AbortSignal): Promise<void> {
    if (signal.aborted) return Promise.reject(new DOMException("Aborted", "AbortError"));
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        signal.removeEventListener("abort", onAbort);
        resolve();
      }, ms);
      function onAbort() {
        clearTimeout(timer);
        reject(new DOMException("Aborted", "AbortError"));
      }
      signal.addEventListener("abort", onAbort, { once: true });
    });
  }

  async function waitForRestoreJob(jobId: string): Promise<RestoreJobResponse> {
    pollController?.abort();
    const controller = new AbortController();
    pollController = controller;
    try {
      for (let tick = 0; tick < POLL_MAX_TICKS; tick++) {
        const status = await getRestoreJobStatus(browserClient(scope), jobId, controller.signal);
        if (status.status === "COMPLETED" || status.status === "FAILED") {
          return status;
        }
        await abortableSleep(1000, controller.signal);
      }
      throw new Error("Timed out waiting for restore job.");
    } finally {
      if (pollController === controller) pollController = null;
    }
  }

  async function runPreflight() {
    if (busy || !session || !strategyAllowed(session.strategy) || sessionLocked) {
      return;
    }
    busy = true;
    refusal = null;
    try {
      const queued = await preflightRestoreSession(browserClient(scope), session.id);
      preflightJob = await waitForRestoreJob(queued.job_id);
      await refreshSessionFromServer(session.id);
    } catch (failure) {
      if (failure instanceof DOMException && failure.name === "AbortError") return;
      refusal = classifyBackupFailure(failure);
    } finally {
      busy = false;
    }
  }

  async function findStagedSnapshotPaged(sessionId: string, signal: AbortSignal) {
    const pageSize = 100;
    const maxPages = 5;
    for (let pageIdx = 0; pageIdx < maxPages; pageIdx++) {
      const list = await listBackups(
        browserClient(scope),
        connection.id,
        { limit: pageSize, offset: pageIdx * pageSize },
        signal
      );
      const found = findStagedSnapshot(list.backups, sessionId);
      if (found) return found;
      if (list.backups.length < pageSize) break;
    }
    return null;
  }

  async function stageDownloadAndHash() {
    if (busy || !session || sessionLocked) return;
    stageController?.abort();
    const controller = new AbortController();
    stageController = controller;
    busy = true;
    refusal = null;
    snapshotExpired = false;
    try {
      const staged = await stageRestoreSnapshot(
        browserClient(scope),
        session.id,
        controller.signal
      );
      session = staged;

      const snap = await findStagedSnapshotPaged(staged.id, controller.signal);
      if (!snap) {
        throw new Error(
          "Staged pre-restore snapshot could not be found in the connection backups."
        );
      }

      const totalParts = Math.max(1, snap.part_count ?? 1);
      const partBlobs: Blob[] = [];
      for (let part = 1; part <= totalParts; part++) {
        const res = await downloadBackup(
          browserClient(scope),
          connection.id,
          snap.id,
          { part },
          controller.signal
        );
        let partBlob: Blob;
        if ((res.headers.get("content-type") ?? "").includes("application/json")) {
          const link = (await res.json()) as BackupDownloadLink;
          const upstream = await fetch(link.url, { signal: controller.signal });
          if (!upstream.ok) {
            throw new Error(`Snapshot download failed for part ${part} (${upstream.status}).`);
          }
          partBlob = await upstream.blob();
        } else {
          partBlob = await res.blob();
        }
        partBlobs.push(partBlob);
      }
      const blob = new Blob(partBlobs);

      const sha256 = await hashBlobSha256(blob);
      if (controller.signal.aborted) return;
      snapshotDownloaded = {
        sha256,
        sizeBytes: blob.size,
        downloadedAt: new Date().toISOString(),
      };
    } catch (failure) {
      if (controller.signal.aborted) return;
      refusal = classifyBackupFailure(failure);
    } finally {
      if (stageController === controller) stageController = null;
      busy = false;
    }
  }

  async function submitSnapshotAck() {
    if (busy || !session || !snapshotDownloaded || snapshotExpired || sessionLocked) return;
    busy = true;
    refusal = null;
    try {
      session = await acknowledgeRestoreSnapshot(browserClient(scope), session.id, {
        sha256: snapshotDownloaded.sha256,
        size_bytes: snapshotDownloaded.sizeBytes,
        downloaded_at: snapshotDownloaded.downloadedAt,
      });
      toast.success(m.restore_snapshot_ack());
    } catch (failure) {
      refusal = classifyBackupFailure(failure);
    } finally {
      busy = false;
    }
  }

  async function runRewindSimulation() {
    if (busy || !session || sessionLocked) return;
    busy = true;
    refusal = null;
    try {
      simulation = await simulateRestoreRewind(browserClient(scope), session.id);
    } catch (failure) {
      refusal = classifyBackupFailure(failure);
    } finally {
      busy = false;
    }
  }

  async function runRestore() {
    if (busy || !session || isRestoreSessionTerminal(session.state)) return;
    if (!strategyAllowed(session.strategy) || !isStartStateAllowed(session)) return;
    if (reconcileInputBlocksStart) return;
    busy = true;
    refusal = null;
    try {
      const queued = await startRestoreSession(browserClient(scope), session.id, {
        conflict_strategy: conflictStrategy,
        selected_tables:
          session.strategy === "handpick"
            ? selectedTables.length > 0
              ? selectedTables
              : (session.choices?.selected_tables ?? null)
            : null,
      });
      applyJob = await waitForRestoreJob(queued.job_id);
      await refreshSessionFromServer(session.id);
      if (applyJob.status === "COMPLETED") {
        toast.success(m.restore_completed_title());
      }
    } catch (failure) {
      if (failure instanceof DOMException && failure.name === "AbortError") return;
      const classified = classifyBackupFailure(failure);
      refusal = classified;
      if (classified.kind === "table_missing_live") {
        if (classified.missingTables.length > 0) {
          missingLiveTables = classified.missingTables;
          recreateFlow.edit();
        } else {
          refusal = { ...classified, message: m.restore_missing_tables_empty() };
        }
      }
    } finally {
      busy = false;
    }
  }

  async function confirmAbort(signal: AbortSignal) {
    if (!session) return;
    abortError = null;
    try {
      session = await abortRestoreSession(browserClient(scope), session.id, signal);
      toast.success(m.restore_aborted_title());
    } catch (failure) {
      abortError = classifyBackupFailure(failure).message;
      throw failure;
    }
  }
</script>

<PageHeader title={m.restore_title()} lead={m.restore_lead({ label: backup.label })}>
  {#snippet actions()}
    {#if session}
      <StatusBadge kind="restore" value={session.state} />
    {/if}
    {#if session && !isRestoreSessionTerminal(session.state)}
      <Button
        type="button"
        variant="destructive"
        size="sm"
        onclick={() => (abortOpen = true)}
        data-testid="abort-restore-btn"
      >
        {m.restore_abort()}
      </Button>
    {/if}
  {/snippet}
</PageHeader>

<div class="flex flex-col gap-6" data-testid="restore-wizard">
  {#if !restoreAccess.allowed}
    <Alert.Root variant="destructive" data-testid="restore-access-blocker">
      <ShieldAlertIcon class="size-4" aria-hidden="true" />
      <Alert.Title>{restoreAccess.blocker.label}</Alert.Title>
      {#if restoreAccess.blocker.message}
        <Alert.Description>{restoreAccess.blocker.message}</Alert.Description>
      {/if}
    </Alert.Root>
  {/if}

  {#if session?.state === "recovery_required"}
    <Alert.Root variant="destructive" data-testid="restore-recovery-alert">
      <ShieldAlertIcon class="size-4" aria-hidden="true" />
      <Alert.Description class="flex flex-wrap items-center justify-between gap-2">
        <div class="flex flex-col gap-1">
          <span>{m.restore_recovery_required()}</span>
          {#if session.failure_code || session.failure_detail}
            <p class="font-mono text-xs" data-testid="restore-failure-diagnostic">
              {[session.failure_code, session.failure_detail].filter(Boolean).join(": ")}
            </p>
          {/if}
        </div>
        <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- pathOf localizes route href -->
        <Button
          size="sm"
          variant="outline"
          href={pathOf("/w/[workspaceId]/settings/support-access", { workspaceId })}
        >
          {m.restore_support_access()}
        </Button>
      </Alert.Description>
    </Alert.Root>
  {:else if (session?.state === "aborted" || session?.state === "aborted_snapshot_expired") && (session.failure_code || session.failure_detail)}
    <Alert.Root variant="destructive" data-testid="restore-aborted-diagnostic">
      <AlertTriangleIcon class="size-4" aria-hidden="true" />
      <Alert.Description class="font-mono text-xs">
        {#if session.failure_code}{session.failure_code}{/if}{#if session.failure_code && session.failure_detail}:
        {/if}{#if session.failure_detail}{session.failure_detail}{/if}
      </Alert.Description>
    </Alert.Root>
  {:else if session?.state === "needs_decision"}
    <Alert.Root data-testid="restore-needs-decision-alert">
      <AlertTriangleIcon class="size-4 text-warning" aria-hidden="true" />
      <Alert.Title>Conflict decision required</Alert.Title>
      <Alert.Description class="flex flex-col gap-2 text-sm">
        <p>
          Row conflicts were detected for this restore session. Choose a conflict strategy below
          (`skip`, `overwrite`, or `review`) to continue, or abort the session.
        </p>
        {#if preflightJob?.result && preflightJob.result.kind === "preflight"}
          {@const conflictTables = Object.keys(preflightJob.result.conflict_report)}
          {#if conflictTables.length > 0}
            <p class="font-mono text-xs">Tables: {conflictTables.join(", ")}</p>
          {/if}
        {/if}
        <div class="flex flex-wrap gap-2 pt-1">
          <Button
            type="button"
            size="sm"
            variant="outline"
            onclick={() => {
              conflictStrategy = "skip";
            }}
          >
            Choose skip
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onclick={() => {
              conflictStrategy = "overwrite";
            }}
          >
            Choose overwrite
          </Button>
          <Button type="button" size="sm" variant="destructive" onclick={() => (abortOpen = true)}>
            {m.restore_abort()}
          </Button>
        </div>
      </Alert.Description>
    </Alert.Root>
  {/if}

  {#if refusal}
    <Alert.Root variant="destructive" data-testid="restore-refusal-alert">
      <AlertTriangleIcon class="size-4" aria-hidden="true" />
      <Alert.Description class="flex flex-wrap items-center justify-between gap-2">
        <span>
          {#if refusal.kind === "lease_unavailable"}
            {m.restore_lease_busy()}
          {:else if refusal.kind === "proposal_stale"}
            {m.restore_stale_proposal()}
          {:else}
            {refusal.message}
          {/if}
        </span>
        {#if refusal.kind === "proposal_stale"}
          <Button type="button" size="sm" variant="outline" onclick={loadProposal}>
            <RefreshCwIcon class="size-3.5" aria-hidden="true" />
            Refresh proposal
          </Button>
        {/if}
      </Alert.Description>
    </Alert.Root>
  {/if}

  {#if missingLiveTables.length > 0}
    <Card.Root data-testid="recreate-tables-card">
      <Card.Header>
        <Card.Title class="text-base">{m.restore_recreate_tables()}</Card.Title>
        <Card.Description class="font-mono text-xs">
          {missingLiveTables.join(", ")}
        </Card.Description>
      </Card.Header>
      <Card.Content>
        <SchemaChangePanel
          flow={recreateFlow}
          title={m.restore_recreate_tables()}
          target={missingLiveTables.join(", ")}
        />
      </Card.Content>
    </Card.Root>
  {/if}

  <Card.Root>
    <Card.Header>
      <Card.Title class="text-base">{m.restore_step_proposal()}</Card.Title>
    </Card.Header>
    <Card.Content class="flex flex-col gap-4">
      {#if !proposal}
        <Button
          type="button"
          disabled={busy}
          onclick={loadProposal}
          data-testid="load-proposal-btn"
        >
          {m.restore_step_proposal()}
        </Button>
      {:else}
        <Tabs.Root value={proposalTab} onValueChange={switchProposalTab}>
          <Tabs.List>
            <Tabs.Trigger value="summary">{m.restore_proposal_summary()}</Tabs.Trigger>
            <Tabs.Trigger value="sql" data-testid="proposal-sql-tab">
              {m.restore_proposal_sql_tab()}
            </Tabs.Trigger>
          </Tabs.List>
          <Tabs.Content value="summary" class="flex flex-col gap-4 pt-3">
            <RadioGroup.Root
              value={strategy}
              disabled={session !== null}
              onValueChange={(next) => {
                if (
                  next === "handpick" ||
                  next === "diff_and_reconcile" ||
                  next === "rewind_then_restore"
                ) {
                  strategy = next;
                  sessionIdempotencyKey = crypto.randomUUID();
                }
              }}
              class="flex flex-col gap-2"
            >
              {#each proposal.actions as item (item.action)}
                {@const accessForStrategy = strategyAccess(item.action)}
                {@const blocked = isStrategyBlocked(item)}
                {@const riskLevel = severityRiskLevel(item.max_severity)}
                <label class="flex items-start justify-between gap-3 rounded-lg border p-3 text-sm">
                  <div class="flex items-start gap-2.5">
                    <RadioGroup.Item value={item.action} disabled={session !== null || blocked} />
                    <div class="flex flex-col gap-0.5">
                      <span class="font-medium">{item.action}</span>
                      {#if item.reason}
                        <span class="text-xs text-text-secondary">{item.reason}</span>
                      {:else if !accessForStrategy.allowed}
                        <span class="text-xs text-text-secondary">
                          {accessForStrategy.blocker.label}
                        </span>
                      {/if}
                    </div>
                  </div>
                  <div class="flex items-center gap-2">
                    {#if riskLevel !== null}
                      <RiskBadge level={riskLevel} />
                    {/if}
                    <Badge variant="outline">{item.status}</Badge>
                  </div>
                </label>
              {/each}
            </RadioGroup.Root>

            {#if !session}
              <div>
                <Button
                  type="button"
                  disabled={busy ||
                    !strategyAllowed(strategy) ||
                    proposal.actions.some((a) => a.action === strategy && a.status !== "ready")}
                  onclick={createSession}
                  data-testid="create-restore-session-btn"
                >
                  {#if busy}
                    <LoaderCircleIcon class="size-4 animate-spin" aria-hidden="true" />
                  {/if}
                  {m.restore_create_session()}
                </Button>
              </div>
            {/if}
          </Tabs.Content>
          <Tabs.Content value="sql" class="pt-3">
            {#if loadingSql}
              <p class="text-sm text-text-secondary">Loading SQL...</p>
            {:else if proposalSql !== null}
              <CodeView code={proposalSql} label="Restore proposal SQL" />
            {/if}
          </Tabs.Content>
        </Tabs.Root>
      {/if}
    </Card.Content>
  </Card.Root>

  {#if session}
    <Card.Root>
      <Card.Header>
        <Card.Title class="text-base">{m.restore_step_session()}</Card.Title>
      </Card.Header>
      <Card.Content class="flex flex-col gap-3">
        <div class="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            disabled={busy || !strategyAllowed(session.strategy) || sessionLocked}
            onclick={runPreflight}
            data-testid="run-preflight-btn"
          >
            {m.restore_preflight_run()}
          </Button>
          {#if session.strategy === "rewind_then_restore"}
            <Button
              type="button"
              variant="outline"
              disabled={busy || !rewindAccess.allowed || sessionLocked}
              onclick={runRewindSimulation}
              data-testid="simulate-rewind-btn"
            >
              {m.restore_simulate_run()}
            </Button>
          {/if}
        </div>

        {#if preflightJob?.status === "FAILED"}
          <Alert.Root variant="destructive" data-testid="preflight-error">
            <AlertTriangleIcon class="size-4" aria-hidden="true" />
            <Alert.Description>
              {preflightJob.error ?? "Preflight failed."}
            </Alert.Description>
          </Alert.Root>
        {:else if preflightJob?.result && preflightJob.result.kind === "preflight"}
          <Alert.Root data-testid="preflight-result">
            <CheckCircle2Icon class="size-4 text-success" aria-hidden="true" />
            <Alert.Description>
              {preflightJob.result.has_conflicts
                ? m.restore_preflight_conflicts({
                    count: Object.keys(preflightJob.result.conflict_report).length,
                  })
                : m.restore_preflight_clean()}
            </Alert.Description>
          </Alert.Root>
        {/if}

        {#if simulation}
          <div class="rounded-lg border p-3 text-sm" data-testid="rewind-simulation-result">
            <p class="font-medium">
              Rewind hops: {simulation.rewind_hops} · {simulation.data_loss_estimate.reason}
            </p>
          </div>
        {/if}
      </Card.Content>
    </Card.Root>

    <Card.Root>
      <Card.Header>
        <Card.Title class="text-base">{m.restore_step_snapshot()}</Card.Title>
      </Card.Header>
      <Card.Content class="flex flex-col gap-3">
        <div class="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            disabled={busy || !restoreAccess.allowed || sessionLocked}
            onclick={stageDownloadAndHash}
            data-testid="stage-download-snapshot-btn"
          >
            <DownloadIcon class="size-4" aria-hidden="true" />
            {m.restore_snapshot_download_hash()}
          </Button>

          {#if snapshotDownloaded && session.state !== "snapshot_downloaded"}
            <Button
              type="button"
              disabled={busy || snapshotExpired || sessionLocked}
              onclick={submitSnapshotAck}
              data-testid="ack-snapshot-btn"
            >
              {m.restore_snapshot_ack()}
            </Button>
          {/if}
        </div>

        {#if snapshotDownloaded}
          <div class="flex flex-col gap-1 text-xs" data-testid="snapshot-verification-info">
            <p class="font-mono">
              {m.restore_snapshot_checksum({ checksum: snapshotDownloaded.sha256 })}
            </p>
            <div class="flex items-center gap-2 text-text-secondary">
              <span>TTL (from download):</span>
              <Countdown
                source={{ expiresInSeconds: PRE_RESTORE_SNAPSHOT_TTL_MS / 1000 }}
                receivedAt={Date.parse(snapshotDownloaded.downloadedAt)}
                onExpire={() => (snapshotExpired = true)}
              />
            </div>
            {#if snapshotExpired}
              <p class="text-error">{m.restore_snapshot_expired()}</p>
            {/if}
          </div>
        {/if}
      </Card.Content>
    </Card.Root>

    <Card.Root>
      <Card.Header>
        <Card.Title class="text-base">{m.restore_step_execute()}</Card.Title>
      </Card.Header>
      <Card.Content class="flex flex-col gap-4">
        {#if reconcileInputBlocksStart}
          <Alert.Root variant="destructive" data-testid="restore-reconcile-input-alert">
            <AlertTriangleIcon class="size-4" aria-hidden="true" />
            <Alert.Description>{m.restore_reconcile_input_required()}</Alert.Description>
          </Alert.Root>
        {/if}

        {#if session.strategy === "handpick" && proposalTables.length > 0}
          <fieldset class="flex flex-col gap-2" data-testid="handpick-tables-picker">
            <legend class="text-sm font-medium">Tables to restore</legend>
            <div class="flex flex-wrap gap-3">
              {#each proposalTables as tableName (tableName)}
                <label class="flex items-center gap-2 font-mono text-xs">
                  <Checkbox
                    checked={selectedTables.includes(tableName)}
                    disabled={busy || sessionLocked}
                    onCheckedChange={(checked) => {
                      if (checked) {
                        if (!selectedTables.includes(tableName)) {
                          selectedTables = [...selectedTables, tableName];
                        }
                      } else {
                        selectedTables = selectedTables.filter((t) => t !== tableName);
                      }
                    }}
                  />
                  {tableName}
                </label>
              {/each}
            </div>
          </fieldset>
        {/if}

        <RadioGroup.Root
          value={conflictStrategy}
          disabled={busy || sessionLocked}
          onValueChange={(next) => {
            if (next === "skip" || next === "overwrite" || next === "review") {
              conflictStrategy = next;
            }
          }}
          class="flex flex-wrap gap-4"
        >
          <label class="flex items-center gap-2 text-sm">
            <RadioGroup.Item value="skip" />
            {m.restore_on_conflict_skip()}
          </label>
          <label class="flex items-center gap-2 text-sm">
            <RadioGroup.Item value="overwrite" />
            {m.restore_on_conflict_overwrite()}
          </label>
          <label class="flex items-center gap-2 text-sm">
            <RadioGroup.Item value="review" />
            {m.restore_on_conflict_fail()}
          </label>
        </RadioGroup.Root>

        <div>
          <Button
            type="button"
            disabled={!canStartRestore}
            onclick={runRestore}
            data-testid="start-restore-btn"
          >
            {#if busy}
              <LoaderCircleIcon class="size-4 animate-spin" aria-hidden="true" />
            {:else}
              <PlayIcon class="size-4" aria-hidden="true" />
            {/if}
            {m.restore_start()}
          </Button>
        </div>

        {#if applyJob?.status === "FAILED"}
          <Alert.Root variant="destructive" data-testid="restore-failed-alert">
            <AlertTriangleIcon class="size-4" aria-hidden="true" />
            <Alert.Description>
              {applyJob.error ?? "Restore job failed."}
            </Alert.Description>
          </Alert.Root>
        {:else if applyJob?.status === "COMPLETED"}
          <Alert.Root data-testid="restore-complete-alert">
            <CheckCircle2Icon class="size-4 text-success" aria-hidden="true" />
            <Alert.Title>{m.restore_completed_title()}</Alert.Title>
          </Alert.Root>
        {/if}
      </Card.Content>
    </Card.Root>
  {/if}
</div>

<ConfirmDialog
  bind:open={abortOpen}
  title={m.restore_abort()}
  target={session?.id ?? backup.label}
  consequence={m.restore_abort_consequence()}
  confirmLabel={m.restore_abort()}
  destructive={true}
  onConfirm={confirmAbort}
>
  {#if abortError}
    <p class="text-sm text-error" role="alert">{abortError}</p>
  {/if}
</ConfirmDialog>
