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

  let proposal = $state<RestoreProposalResponse | null>(untrack(() => initialProposal));
  let proposalTab = $state<"summary" | "sql">("summary");
  let proposalSql = $state<string | null>(null);
  let loadingSql = $state(false);

  let session = $state<RestoreSessionResponse | null>(untrack(() => initialSession));
  let strategy = $state<RestoreProposalAction["action"]>(
    untrack(() => initialSession?.strategy ?? "handpick")
  );
  let conflictStrategy = $state<NonNullable<RestoreExecutionRequest["conflict_strategy"]>>("skip");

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
    access: () => restoreAccess,
    applyAccess: () => can("schema.apply", ctx),
    policy: () => policy,
    securityChange: false,
    onSettled: (settled) => {
      if (settled.status === "applied") {
        missingLiveTables = [];
        refusal = null;
        recreateFlow.close();
        toast.success(m.restore_recreate_tables());
      }
    },
  });

  $effect(() => {
    const wsScope = { workspaceId, connectionId: connection.id };
    const off = subscribe("restore_session_progress", wsScope, (event) => {
      if (session && event.restore_session_id === session.id && event.state) {
        session = { ...session, state: event.state };
      }
    });
    return () => {
      off();
      pollController?.abort();
    };
  });

  async function loadProposal() {
    if (busy) return;
    busy = true;
    refusal = null;
    try {
      proposal = await getRestoreProposal(browserClient(scope), connection.id, backup.id);
      proposalSql = null;
    } catch (failure) {
      refusal = classifyBackupFailure(failure);
    } finally {
      busy = false;
    }
  }

  async function switchProposalTab(next: string) {
    if (next !== "summary" && next !== "sql") return;
    proposalTab = next;
    if (next === "sql" && proposalSql === null && !loadingSql) {
      loadingSql = true;
      try {
        proposalSql = await getRestoreProposalSql(browserClient(scope), connection.id, backup.id);
      } catch (failure) {
        refusal = classifyBackupFailure(failure);
      } finally {
        loadingSql = false;
      }
    }
  }

  async function createSession() {
    if (busy || !proposal || !restoreAccess.allowed) return;
    busy = true;
    refusal = null;
    try {
      const created = await createRestoreSession(browserClient(scope), connection.id, backup.id, {
        strategy,
        proposal_fingerprint: proposal.schema_delta.fingerprint_sha256,
        idempotency_key: crypto.randomUUID(),
      });
      session = created;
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
        await new Promise((resolve) => setTimeout(resolve, 1000));
      }
      throw new Error("Timed out waiting for restore job.");
    } finally {
      if (pollController === controller) pollController = null;
    }
  }

  async function runPreflight() {
    if (busy || !session) return;
    busy = true;
    refusal = null;
    try {
      const queued = await preflightRestoreSession(browserClient(scope), session.id);
      preflightJob = await waitForRestoreJob(queued.job_id);
      session = { ...session, state: "preflighted" };
    } catch (failure) {
      refusal = classifyBackupFailure(failure);
    } finally {
      busy = false;
    }
  }

  async function stageDownloadAndHash() {
    if (busy || !session) return;
    busy = true;
    refusal = null;
    snapshotExpired = false;
    try {
      const staged = await stageRestoreSnapshot(browserClient(scope), session.id);
      session = staged;

      const list = await listBackups(browserClient(scope), connection.id, { limit: 50, offset: 0 });
      const snap = findStagedSnapshot(list.backups, staged.id);
      if (!snap) {
        throw new Error(
          "Staged pre-restore snapshot could not be found in the connection backups."
        );
      }

      const res = await downloadBackup(browserClient(scope), connection.id, snap.id, { part: 0 });
      let blob: Blob;
      if ((res.headers.get("content-type") ?? "").includes("application/json")) {
        const link = (await res.json()) as BackupDownloadLink;
        const upstream = await fetch(link.url);
        if (!upstream.ok) throw new Error(`Snapshot download failed (${upstream.status}).`);
        blob = await upstream.blob();
      } else {
        blob = await res.blob();
      }

      const sha256 = await hashBlobSha256(blob);
      snapshotDownloaded = {
        sha256,
        sizeBytes: blob.size,
        downloadedAt: new Date().toISOString(),
      };
    } catch (failure) {
      refusal = classifyBackupFailure(failure);
    } finally {
      busy = false;
    }
  }

  async function submitSnapshotAck() {
    if (busy || !session || !snapshotDownloaded || snapshotExpired) return;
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
    if (busy || !session) return;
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
    if (busy || !session) return;
    busy = true;
    refusal = null;
    try {
      const queued = await startRestoreSession(browserClient(scope), session.id, {
        conflict_strategy: conflictStrategy,
        selected_tables: session.choices?.selected_tables ?? null,
      });
      applyJob = await waitForRestoreJob(queued.job_id);
      session = {
        ...session,
        state: applyJob.status === "FAILED" ? "recovery_required" : "committed",
      };
      if (applyJob.status === "COMPLETED") {
        toast.success(m.restore_completed_title());
      }
    } catch (failure) {
      const classified = classifyBackupFailure(failure);
      refusal = classified;
      if (classified.kind === "table_missing_live") {
        missingLiveTables = proposal?.schema_delta.summary.changed_tables ?? ["public.orders"];
        recreateFlow.edit();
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
      <Alert.Description>{m.restore_recovery_required()}</Alert.Description>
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
                }
              }}
              class="flex flex-col gap-2"
            >
              {#each proposal.actions as item (item.action)}
                <label class="flex items-start justify-between gap-3 rounded-lg border p-3 text-sm">
                  <div class="flex items-start gap-2.5">
                    <RadioGroup.Item value={item.action} disabled={session !== null} />
                    <div class="flex flex-col gap-0.5">
                      <span class="font-medium">{item.action}</span>
                      {#if item.reason}
                        <span class="text-xs text-text-secondary">{item.reason}</span>
                      {/if}
                    </div>
                  </div>
                  <div class="flex items-center gap-2">
                    <RiskBadge level={item.max_severity === "lossy" ? "destructive" : "normal"} />
                    <Badge variant="outline">{item.status}</Badge>
                  </div>
                </label>
              {/each}
            </RadioGroup.Root>

            {#if !session}
              <div>
                <Button
                  type="button"
                  disabled={busy || !restoreAccess.allowed}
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
            disabled={busy || !restoreAccess.allowed}
            onclick={runPreflight}
            data-testid="run-preflight-btn"
          >
            {m.restore_preflight_run()}
          </Button>
          {#if session.strategy === "rewind_then_restore"}
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onclick={runRewindSimulation}
              data-testid="simulate-rewind-btn"
            >
              {m.restore_simulate_run()}
            </Button>
          {/if}
        </div>

        {#if preflightJob?.result && preflightJob.result.kind === "preflight"}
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
            disabled={busy || !restoreAccess.allowed}
            onclick={stageDownloadAndHash}
            data-testid="stage-download-snapshot-btn"
          >
            <DownloadIcon class="size-4" aria-hidden="true" />
            {m.restore_snapshot_download_hash()}
          </Button>

          {#if snapshotDownloaded && session.state !== "snapshot_downloaded"}
            <Button
              type="button"
              disabled={busy || snapshotExpired}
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
              <span>TTL:</span>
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
        <RadioGroup.Root
          value={conflictStrategy}
          disabled={busy || isRestoreSessionTerminal(session.state)}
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
            disabled={busy || !restoreAccess.allowed || isRestoreSessionTerminal(session.state)}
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

        {#if applyJob?.status === "COMPLETED"}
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
  consequence={m.restore_abort()}
  confirmLabel={m.restore_abort()}
  destructive={true}
  onConfirm={confirmAbort}
>
  {#if abortError}
    <p class="text-sm text-error" role="alert">{abortError}</p>
  {/if}
</ConfirmDialog>
