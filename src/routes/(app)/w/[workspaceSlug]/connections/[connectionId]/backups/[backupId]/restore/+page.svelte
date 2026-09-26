<!-- src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/backups/[backupId]/restore/+page.svelte -->
<script lang="ts">
  import { page } from "$app/stores";
  import { goto } from "$app/navigation";
  import { onMount, onDestroy } from "svelte";
  import { createCalyphantApi } from "$lib/api";
  import { readAccessToken } from "$lib/utils/auth-cookies";
  import { toast } from "$lib/stores/toast.svelte";
  import { workspaceScopedStatusMessage } from "$lib/utils/workspace-api-errors";
  import { createBackupsStore } from "$lib/stores/backups.svelte";
  import {
    isSessionTerminal,
    toRestoreActionViews,
    toSessionStateKind,
    type RestoreActionView,
  } from "$lib/viewmodels/backups";
  import type {
    BackupsBackupRecord,
    BackupsRestoreProposalResponse,
    BackupsRestoreSessionResponse,
    BackupsRestoreSessionStrategy,
    BackupsRestoreStrategy,
    BackupsSchemaDeltaOperationEntry,
    BackupsSessionReconciliation,
    BackupsSimulateRewindResponse,
    ConnectionResponse,
  } from "$lib/api";
  import ImportBackupModal from "$lib/components/backups/ImportBackupModal.svelte";

  const api = createCalyphantApi({
    getAccessToken: () => readAccessToken(),
  });
  const backupsApi = api.engine.backups;
  const conn = $derived($page.data?.connection as ConnectionResponse | undefined);
  const connId = $derived($page.data?.connectionId as string);
  const slug = $derived($page.data?.workspaceSlug as string);
  const backupId = $derived(($page.params as Record<string, string>).backupId);

  type Step =
    | "proposal"
    | "creating"
    | "preflight"
    | "snapshot"
    | "acknowledge"
    | "simulate"
    | "configure"
    | "starting"
    | "done"
    | "failed";

  let store = $state<ReturnType<typeof createBackupsStore> | null>(null);
  let alive = true;
  let wizController: AbortController | null = null;
  let step = $state<Step>("proposal");
  let stepError = $state("");
  let proposalLoading = $state(true);
  let proposal = $state<BackupsRestoreProposalResponse | null>(null);
  let backupLabel = $state("Backup");
  let actions = $derived<RestoreActionView[]>(
    proposal ? toRestoreActionViews(proposal.actions) : []
  );

  let strategy = $state<BackupsRestoreSessionStrategy | null>(null);
  let idempotencyKey = $state("");
  let session = $state<BackupsRestoreSessionResponse | null>(null);
  let jobStatus = $state("PENDING");
  // True while a best-effort abort is in flight for a session being abandoned
  // (Back / Start over) — blocks re-entrant clicks during that request.
  let leavingSession = $state(false);
  let showSql = $state(false);
  let sqlText = $state<string | null>(null);
  let sqlLoading = $state(false);

  // Snapshot stage state.
  let stagedAt = $state<number | null>(null);
  let now = $state(Date.now());
  let countdownTimer: ReturnType<typeof setInterval> | null = null;
  let snapshotBackupId = $state<string | null>(null);
  let snapshotBlob = $state<Blob | null>(null);
  let snapshotHash = $state("");
  let snapshotSize = $state(0);
  let snapshotDownloading = $state(false);

  // Simulate state.
  let simulation = $state<BackupsSimulateRewindResponse | null>(null);

  // Configure state.
  let conflictStrategy = $state<BackupsRestoreStrategy>("overwrite");
  let selectedTables = $state<string[]>([]);
  let reconValues = $state<Record<string, string>>({});
  let showImport = $state(false);

  const SNAPSHOT_TTL_MS = 24 * 3_600_000;
  const sessionState = $derived(session ? toSessionStateKind(session.state) : null);
  const terminal = $derived(sessionState !== null && isSessionTerminal(sessionState));
  const msLeft = $derived(stagedAt === null ? null : Math.max(0, stagedAt + SNAPSHOT_TTL_MS - now));
  const snapshotUrgent = $derived(msLeft !== null && msLeft < 3_600_000);

  const candidateTables = $derived.by(() => {
    if (!proposal) return [];
    const s = proposal.schema_delta.summary;
    return [...new Set([...s.added_tables, ...s.changed_tables, ...s.unchanged_tables])];
  });

  const reconOps = $derived.by((): BackupsSchemaDeltaOperationEntry[] => {
    if (!proposal || strategy === "rewind_then_restore") return [];
    return proposal.schema_delta.operations.filter((op) => op.requires_input.length > 0);
  });

  function newIdempotencyKey(): string {
    return `restore-${Date.now().toString(36)}-${crypto.randomUUID().slice(0, 8)}`;
  }

  function wizSignal(): AbortSignal {
    wizController?.abort();
    wizController = new AbortController();
    return wizController.signal;
  }

  function scopedMessage(status: number | undefined, fallback: string): string {
    const scoped = workspaceScopedStatusMessage(status);
    if (scoped) {
      toast.error(scoped.title, scoped.message);
      return scoped.message ?? fallback;
    }
    return fallback;
  }

  function fail(message: string, next: Step = "failed") {
    stepError = message;
    step = next;
  }

  // ── Load ──
  async function loadProposal() {
    proposalLoading = true;
    stepError = "";
    const signal = wizSignal();
    try {
      const [propRes, listRes] = await Promise.all([
        backupsApi.getRestoreProposal(connId, backupId, undefined, signal),
        backupsApi.listBackups(connId, {}, undefined, signal),
      ]);
      if (!alive) return;
      if (!propRes.ok) {
        fail(
          scopedMessage(
            propRes.meta.status,
            propRes.error.error ?? "Couldn't load the restore proposal."
          )
        );
        return;
      }
      proposal = propRes.data;
      if (listRes.ok) {
        backupLabel = listRes.data.backups.find((b) => b.id === backupId)?.label ?? "Backup";
      }
      step = "proposal";
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      if (!alive) return;
      fail("Network error.");
    } finally {
      if (alive) proposalLoading = false;
    }
  }

  async function loadSql() {
    if (sqlText !== null || sqlLoading) return;
    sqlLoading = true;
    const signal = wizSignal();
    try {
      const res = await backupsApi.getRestoreProposalAsSql(connId, backupId, undefined, signal);
      if (!alive) return;
      sqlText = res.ok ? await res.text() : "-- Couldn't render the SQL preview.";
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      sqlText = "-- Couldn't render the SQL preview.";
    } finally {
      if (alive) sqlLoading = false;
    }
  }

  // ── Create session + preflight ──
  async function chooseStrategy(s: BackupsRestoreSessionStrategy, retry = false) {
    if (!proposal || step === "creating" || step === "preflight") return;
    if (!retry) idempotencyKey = newIdempotencyKey();
    strategy = s;
    step = "creating";
    stepError = "";
    const signal = wizSignal();
    try {
      const res = await backupsApi.createRestoreSession(
        connId,
        backupId,
        {
          strategy: s,
          proposal_fingerprint: proposal.schema_delta.fingerprint_sha256,
          idempotency_key: idempotencyKey,
        },
        undefined,
        signal
      );
      if (!alive) return;
      if (!res.ok) {
        const kind = backupsApi.classifyFailure(res);
        if (kind === "restore_proposal_stale") {
          toast.warning("Schema changed", "Fetching a fresh proposal — pick the action again.");
          proposal = null;
          strategy = null;
          await loadProposal();
          return;
        }
        if (kind === "idempotency_key_reused" && !retry) {
          await chooseStrategy(s, true);
          return;
        }
        fail(
          scopedMessage(res.meta.status, res.error.error ?? "Couldn't create the restore session."),
          "proposal"
        );
        strategy = null;
        return;
      }
      session = res.data;
      store?.setRestoreSessionId(session.id);
      await runPreflight();
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      if (!alive) return;
      fail("Network error.", "proposal");
      strategy = null;
    }
  }

  function runPreflight(): Promise<void> {
    if (!session) return Promise.resolve();
    step = "preflight";
    const id = session.id;
    return new Promise((resolve) => {
      const signal = wizSignal();
      backupsApi
        .preflightRestoreSession(id, undefined, signal)
        .then((res) => {
          if (!alive) {
            resolve();
            return;
          }
          if (!res.ok) {
            // Lock contention is transient — back to the action picker with a
            // retry-shortly message, never a terminal failure.
            if (backupsApi.classifyFailure(res) === "restore_lock_contention") {
              step = "proposal";
              stepError =
                "Another restore or migration currently holds this connection. Wait a few seconds, then pick the action again.";
              strategy = null;
              session = null;
            } else {
              fail(
                scopedMessage(res.meta.status, res.error.error ?? "Preflight failed."),
                "proposal"
              );
            }
            resolve();
            return;
          }
          jobStatus = "QUEUED";
          store?.trackJob(res.data.job_id, (outcome) => {
            if (outcome.kind === "completed" || outcome.kind === "failed") {
              jobStatus = outcome.job.status;
            }
            if (outcome.kind === "completed") {
              // The worker flips proposed → preflighted; no session body comes
              // back on this route, so advance optimistically.
              if (session && session.id === id) session = { ...session, state: "preflighted" };
              step = strategy === "rewind_then_restore" ? "snapshot" : "configure";
              if (strategy !== "rewind_then_restore") enterConfigure();
            } else if (outcome.kind === "failed") {
              fail(outcome.job.error ?? "Preflight failed.", "proposal");
            } else {
              fail(
                outcome.kind === "expired"
                  ? "The preflight result expired. Start again from the proposal."
                  : "Network error during preflight.",
                "proposal"
              );
            }
            resolve();
          });
        })
        .catch((err: unknown) => {
          if (err instanceof DOMException && err.name === "AbortError") {
            resolve();
            return;
          }
          if (!alive) {
            resolve();
            return;
          }
          fail("Network error.", "proposal");
          resolve();
        });
    });
  }

  // ── Snapshot ──
  async function stageSnapshot() {
    if (!session) return;
    stepError = "";
    step = "snapshot";
    const signal = wizSignal();
    try {
      const res = await backupsApi.stageRestoreSnapshot(session.id, undefined, signal);
      if (!alive) return;
      if (!res.ok) {
        fail(
          scopedMessage(res.meta.status, res.error.error ?? "Couldn't stage the snapshot."),
          "preflight"
        );
        return;
      }
      session = res.data;
      stagedAt = Date.now();
      snapshotBackupId = null;
      snapshotBlob = null;
      snapshotHash = "";
      startCountdown();
      step = "acknowledge";
      await locateSnapshotBackup();
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      if (!alive) return;
      fail("Network error.", "preflight");
    }
  }

  function snapshotLabelFor(sessionId: string): string {
    return `pre-restore-${sessionId.replace(/-/g, "").slice(0, 8)}`;
  }

  async function locateSnapshotBackup() {
    if (!session) return;
    const signal = wizSignal();
    try {
      const res = await backupsApi.listBackups(connId, {}, undefined, signal);
      if (!alive) return;
      if (!res.ok) {
        stepError = scopedMessage(
          res.meta.status,
          "Couldn't find the staged snapshot in the backup list."
        );
        return;
      }
      const label = snapshotLabelFor(session.id);
      snapshotBackupId =
        res.data.backups.find((b: BackupsBackupRecord) => b.label === label)?.id ?? null;
      if (!snapshotBackupId) {
        stepError = `Staged, but no backup labelled "${label}" is visible yet — wait a few seconds and retry.`;
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      if (!alive) return;
      stepError = "Network error while locating the staged snapshot.";
    }
  }

  async function sha256Hex(bytes: ArrayBuffer): Promise<string> {
    const digest = await crypto.subtle.digest("SHA-256", bytes);
    return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
  }

  async function downloadSnapshot() {
    if (!snapshotBackupId || snapshotDownloading) return;
    snapshotDownloading = true;
    stepError = "";
    const controller = new AbortController();
    try {
      const res = await backupsApi.downloadBackupBytes(
        connId,
        snapshotBackupId,
        1,
        undefined,
        controller.signal
      );
      if (!res.ok) {
        stepError = scopedMessage(res.status, `Snapshot download failed (${res.status}).`);
        return;
      }
      const blob = await res.blob();
      if (!alive) return;
      snapshotBlob = blob;
      snapshotSize = blob.size;
      snapshotHash = await sha256Hex(await blob.arrayBuffer());
      if (!alive) {
        snapshotBlob = null;
        snapshotHash = "";
        return;
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      stepError = "Network error while downloading the snapshot.";
    } finally {
      snapshotDownloading = false;
    }
  }

  function saveSnapshotCopy() {
    if (!snapshotBlob || !session) return;
    const url = URL.createObjectURL(snapshotBlob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${snapshotLabelFor(session.id)}.calyph.gz`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  async function acknowledgeSnapshot() {
    if (!session || !snapshotHash || snapshotSize <= 0) return;
    stepError = "";
    const signal = wizSignal();
    try {
      const res = await backupsApi.acknowledgeRestoreSnapshot(
        session.id,
        {
          sha256: snapshotHash,
          size_bytes: snapshotSize,
          downloaded_at: new Date().toISOString(),
        },
        undefined,
        signal
      );
      if (!alive) return;
      if (!res.ok) {
        if (res.meta.status === 422) {
          stepError =
            "The server's copy doesn't match this download — it may be corrupted or incomplete. Re-download, then acknowledge again.";
        } else if (res.meta.status === 409) {
          stepError =
            "The staged snapshot already expired. Stage a fresh one, or import the file you saved.";
        } else {
          stepError = scopedMessage(
            res.meta.status,
            res.error.error ?? "Couldn't acknowledge the snapshot."
          );
        }
        return;
      }
      session = res.data;
      stopCountdown();
      if (strategy === "rewind_then_restore") {
        step = "simulate";
        await runSimulation();
      } else {
        step = "configure";
        enterConfigure();
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      if (!alive) return;
      stepError = "Network error.";
    }
  }

  function startCountdown() {
    stopCountdown();
    now = Date.now();
    countdownTimer = setInterval(() => {
      now = Date.now();
    }, 30_000);
  }

  function stopCountdown() {
    if (countdownTimer) {
      clearInterval(countdownTimer);
      countdownTimer = null;
    }
  }

  function fmtCountdown(ms: number | null): string {
    if (ms === null) return "—";
    const h = Math.floor(ms / 3_600_000);
    const m = Math.floor((ms % 3_600_000) / 60_000);
    if (h <= 0) return `${m}m left`;
    return `${h}h ${m}m left`;
  }

  // ── Simulate (rewind only) ──
  async function runSimulation() {
    if (!session) return;
    stepError = "";
    simulation = null;
    const signal = wizSignal();
    try {
      const res = await backupsApi.simulateRewind(session.id, undefined, signal);
      if (!alive) return;
      if (!res.ok) {
        if (res.meta.status === 500) {
          stepError =
            "The rewind plan itself can't be computed (unsafe hop or missing down_sql). Pick Reconcile or Handpick instead — retrying won't help.";
        } else {
          stepError = scopedMessage(
            res.meta.status,
            res.error.error ?? "Couldn't simulate the rewind."
          );
        }
        return;
      }
      simulation = res.data;
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      if (!alive) return;
      stepError = "Network error.";
    }
  }

  // ── Configure + start ──
  function reconKey(op: BackupsSchemaDeltaOperationEntry): string {
    const target = (op.target ?? {}) as Record<string, unknown>;
    const column = (target["column"] as { name?: unknown } | undefined)?.name;
    const name =
      typeof column === "string" && column ? column : (Object.keys(target)[0] ?? "value");
    return `${op.table}.${name}`;
  }

  function reconBucket(
    op: BackupsSchemaDeltaOperationEntry,
    input: string
  ): "defaults" | "casts" | "renames" {
    if (input === "default_value") return "defaults";
    if (input === "cast_expression") return "casts";
    return "renames";
  }

  const CAST_PATTERN = /^[A-Za-z][A-Za-z0-9_ ]{0,62}(\[\])?$/;

  function reconComplete(): boolean {
    return reconOps.every((op) =>
      op.requires_input.every((input) => {
        const value = (reconValues[reconKey(op)] ?? "").trim();
        if (!value) return false;
        if (input === "cast_expression") return CAST_PATTERN.test(value);
        return true;
      })
    );
  }

  function buildReconciliation(): BackupsSessionReconciliation {
    const reconciliation: BackupsSessionReconciliation = {};
    for (const op of reconOps) {
      for (const input of op.requires_input) {
        const bucket = reconBucket(op, input);
        const key = reconKey(op);
        const value = (reconValues[key] ?? "").trim();
        if (!value) continue;
        if (bucket === "defaults")
          reconciliation.defaults = { ...reconciliation.defaults, [key]: value };
        else if (bucket === "casts")
          reconciliation.casts = { ...reconciliation.casts, [key]: value };
        else reconciliation.renames = { ...reconciliation.renames, [key]: value };
      }
    }
    return reconciliation;
  }

  function enterConfigure() {
    selectedTables = strategy === "handpick" ? [...candidateTables] : [];
    reconValues = {};
    step = "configure";
  }

  function toggleTable(table: string, on: boolean) {
    selectedTables = on
      ? [...new Set([...selectedTables, table])]
      : selectedTables.filter((t) => t !== table);
  }

  function configureValid(): boolean {
    if (strategy === "handpick" && selectedTables.length === 0) return false;
    if (selectedTables.length > 100) return false;
    return reconComplete();
  }

  async function startExecutor() {
    if (!session || !configureValid()) return;
    step = "starting";
    stepError = "";
    const signal = wizSignal();
    try {
      const res = await backupsApi.startRestoreSession(
        session.id,
        {
          conflict_strategy: conflictStrategy,
          selected_tables: strategy === "handpick" ? selectedTables : undefined,
          reconciliation: reconOps.length > 0 ? buildReconciliation() : undefined,
        },
        undefined,
        signal
      );
      if (!alive) return;
      if (!res.ok) {
        if (backupsApi.classifyFailure(res) === "restore_proposal_stale") {
          toast.warning(
            "Schema changed",
            "The live schema drifted since the proposal — restart from the top."
          );
          session = null;
          strategy = null;
          proposal = null;
          stepError = "";
          await loadProposal();
          return;
        }
        stepError = scopedMessage(
          res.meta.status,
          res.error.error ?? "Couldn't start the restore."
        );
        step = "configure";
        return;
      }
      jobStatus = "QUEUED";
      store?.trackJob(res.data.job_id, (outcome) => {
        if (outcome.kind === "completed") {
          jobStatus = outcome.job.status;
          // The job envelope carries no session body — confirm the write in
          // the backup list (source flips to restored) rather than claiming
          // a terminal state we cannot read.
          step = "done";
          toast.success("Restore executor finished", "Confirm the result in the backup list.");
        } else if (outcome.kind === "failed") {
          jobStatus = outcome.job.status;
          fail(outcome.job.error ?? "Restore failed.");
        } else {
          fail(
            outcome.kind === "expired"
              ? "The restore result expired before it completed. Check the backup list, then retry if needed."
              : "Network error during restore."
          );
        }
      });
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      if (!alive) return;
      stepError = "Network error.";
      step = "configure";
    }
  }

  // ── Abort (legal from any non-terminal state) ──
  // Deliberately does not early-return on a stale `terminal` read: after
  // `start`'s job reports COMPLETED we never learn whether the session landed
  // in `applied`/`committed` or `needs_decision` (no GET-by-id, and the job's
  // `result` shape is only documented for the legacy phase1/phase2 route) —
  // this is the one action the doc says stays legal through `needs_decision`,
  // so it must stay callable even once the local state looks "done".
  async function abortSession() {
    if (!session) return;
    const id = session.id;
    const signal = wizSignal();
    try {
      const res = await backupsApi.abortRestoreSession(id, undefined, signal);
      if (!alive) return;
      if (!res.ok) {
        if (res.meta.status === 409) {
          // The session was already terminal (committed, previously aborted,
          // or expired) or the id is unknown. We do not know which, so we
          // never claim the database was left unchanged here — only a real
          // 200 response earns that message.
          store?.setRestoreSessionId(null);
          toast.info(
            "Nothing to cancel",
            "This restore session already reached its final state — check the backup list for the outcome."
          );
          step = "done";
          return;
        }
        toast.error("Couldn't cancel", scopedMessage(res.meta.status, res.error.error));
        return;
      }
      session = res.data;
      store?.setRestoreSessionId(null);
      stopCountdown();
      step = "done";
      toast.info("Restore cancelled", "The live database was left unchanged.");
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      if (!alive) return;
      toast.error("Network error", "The cancel request failed — try again.");
    }
  }

  // Leaving the wizard for any reason other than a genuine abort (Back,
  // Start over, or an in-flight simulate-rewind failure) must not just drop
  // `session` client-side: a `preflighted` session holds
  // `restore_lock:{connection_id}` with no TTL reclaim (only staged/
  // downloaded snapshots get force-expired after 24h), so an abandoned
  // session can permanently block every future restore/migration on this
  // connection unless we abort it first.
  async function backToProposal() {
    if (leavingSession) return;
    store?.stopJobTracking();
    stopCountdown();
    if (session && !terminal) {
      leavingSession = true;
      try {
        await backupsApi.abortRestoreSession(session.id, undefined, wizSignal());
      } catch {
        // Best-effort — proceed regardless; a failed cleanup call is still
        // better than blocking navigation on it.
      } finally {
        leavingSession = false;
      }
    }
    if (!alive) return;
    store?.setRestoreSessionId(null);
    session = null;
    strategy = null;
    simulation = null;
    stagedAt = null;
    snapshotBackupId = null;
    snapshotBlob = null;
    stepError = "";
    step = "proposal";
  }

  // Belt-and-suspenders for a closed tab / hard navigation: the fetch below
  // is not guaranteed to complete once the page is torn down, so it is
  // paired with the beforeunload confirmation in onMount, which is the only
  // reliable way to stop that path from happening silently.
  function handleBeforeUnload(e: BeforeUnloadEvent) {
    if (store?.restoreSessionId && !terminal) {
      e.preventDefault();
      e.returnValue = "";
    }
  }

  onMount(() => {
    store = createBackupsStore({
      api: backupsApi,
      getAccessToken: () => readAccessToken(),
      connectionId: connId,
    });
    window.addEventListener("beforeunload", handleBeforeUnload);
    void loadProposal();
  });

  onDestroy(() => {
    alive = false;
    window.removeEventListener("beforeunload", handleBeforeUnload);
    if (session && !terminal) {
      // Fire-and-forget: no signal (wizController is aborted right after),
      // best-effort release of the restore lock on unmount/navigation-away.
      void backupsApi.abortRestoreSession(session.id).catch(() => {});
    }
    wizController?.abort();
    stopCountdown();
    store?.dispose();
    store = null;
  });
</script>

<svelte:head>
  <title>Restore wizard — {conn?.name ?? "Connection"}</title>
</svelte:head>

<div class="wz-page">
  <div class="breadcrumb">
    <a href="/w/{slug}/connections/{connId}/backups" class="breadcrumb__link">
      <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
        <path
          d="M9 2L4 7l5 5"
          stroke="currentColor"
          stroke-width="1.3"
          stroke-linecap="round"
          stroke-linejoin="round"
        />
      </svg>
      Backups
    </a>
    <span class="breadcrumb__sep">/</span>
    <a href="/w/{slug}/connections/{connId}/backups/{backupId}" class="breadcrumb__link"
      >{backupLabel}</a
    >
    <span class="breadcrumb__sep">/</span>
    <span class="breadcrumb__current">Restore wizard</span>
  </div>

  <div class="wz-header">
    <div>
      <h1 class="wz-header__title">Restore wizard</h1>
      <p class="wz-header__sub">
        Reconcile, snapshot, then apply — nothing is written until the final step.
      </p>
    </div>
    <div class="wz-header__right">
      {#if sessionState}
        <span class="session-chip">Session: {sessionState}</span>
      {/if}
      {#if session && !terminal && step !== "proposal"}
        <button class="btn-danger-ghost" onclick={abortSession} disabled={leavingSession}
          >Cancel restore</button
        >
      {/if}
    </div>
  </div>

  {#if proposalLoading}
    <div class="loading-state">
      <svg width="28" height="28" viewBox="0 0 28 28" fill="none" class="spin">
        <circle cx="14" cy="14" r="11" stroke="var(--border)" stroke-width="2" />
        <path
          d="M14 3a11 11 0 0 1 11 11"
          stroke="var(--brand)"
          stroke-width="2"
          stroke-linecap="round"
        />
      </svg>
      <p>Loading restore proposal…</p>
    </div>
  {:else if step === "failed" && !proposal}
    <div class="error-state">
      <p>{stepError || "Couldn't load the restore proposal."}</p>
      <button class="btn-ghost" onclick={loadProposal}>Retry</button>
    </div>
  {:else if proposal}
    <!-- Step 1: pick an action -->
    <section class="wz-card bk-reveal" style="--bk-step-index: 0">
      <h2 class="wz-card__title">1 · Pick a restore action</h2>
      {#if stepError && (step === "proposal" || step === "failed")}
        <p class="inline-error" role="alert">{stepError}</p>
      {/if}
      <div class="action-grid">
        {#each actions as view (view.action)}
          <button
            class="action-card"
            disabled={view.enabled === false || step === "creating" || step === "preflight"}
            onclick={() => chooseStrategy(view.action)}
            title={view.enabled ? view.title : (view.reason ?? view.title)}
          >
            <span class="action-card__title">{view.title}</span>
            {#if view.maxSeverity}
              <span class="severity severity--{view.maxSeverity}"
                >max severity: {view.maxSeverity}</span
              >
            {/if}
            {#if !view.enabled}
              <span class="action-card__reason">{view.reason ?? "Blocked"}</span>
            {/if}
            {#if step === "creating" && strategy === view.action}
              <span class="action-card__busy">Creating session…</span>
            {/if}
          </button>
        {/each}
      </div>
      {#if step === "preflight"}
        <p class="wz-note">
          <span class="spin-xs" aria-hidden="true"></span>
          Preflighting against the live schema… ({jobStatus})
        </p>
      {/if}
      <div class="wz-row">
        <button
          class="btn-outline btn-sm"
          onclick={() => (showSql ? (showSql = false) : ((showSql = true), loadSql()))}
        >
          {showSql ? "Hide SQL preview" : "View as SQL"}
        </button>
      </div>
      {#if showSql}
        <pre class="sql-preview">{sqlLoading ? "Loading…" : (sqlText ?? "")}</pre>
      {/if}
    </section>

    <!-- Step 2: snapshot (mandatory for rewind, recommended otherwise) -->
    {#if session && (step === "snapshot" || step === "acknowledge" || step === "simulate" || step === "configure" || step === "starting" || step === "done")}
      <section class="wz-card bk-reveal" style="--bk-step-index: 1">
        <h2 class="wz-card__title">2 · Stage a safety snapshot</h2>
        {#if stagedAt === null}
          <p class="wz-desc">
            A point-in-time copy of the live database, kept 24 hours. Required before a rewind can
            run; recommended for every other strategy.
          </p>
          <button class="btn-primary" onclick={stageSnapshot}>Stage snapshot</button>
        {:else}
          <div class="snapshot-meta">
            <span class:urgent={snapshotUrgent}>
              Snapshot expires in {fmtCountdown(msLeft)}
            </span>
          </div>
          {#if !snapshotBackupId}
            <p class="wz-desc">Staged — locating its backup record…</p>
            <button class="btn-outline btn-sm" onclick={locateSnapshotBackup}>Retry lookup</button>
          {:else if !snapshotHash}
            <p class="wz-desc">
              Found as <span class="mono">{snapshotLabelFor(session.id)}</span>. Download it, keep
              the file, then acknowledge — the acknowledge step proves you hold a good copy.
            </p>
            <div class="wz-row">
              <button class="btn-outline" onclick={downloadSnapshot} disabled={snapshotDownloading}>
                {#if snapshotDownloading}
                  <span class="spin-xs" aria-hidden="true"></span> Downloading…
                {:else}
                  Download snapshot
                {/if}
              </button>
            </div>
          {:else}
            <p class="wz-desc">
              Downloaded {snapshotSize.toLocaleString()} bytes ·
              <span class="mono">sha256:{snapshotHash.slice(0, 12)}…</span>
            </p>
            <div class="wz-row">
              <button class="btn-outline btn-sm" onclick={saveSnapshotCopy}
                >Save a copy to disk</button
              >
              <button
                class="btn-outline btn-sm"
                onclick={() => {
                  snapshotBlob = null;
                  snapshotHash = "";
                  void downloadSnapshot();
                }}
              >
                Re-download
              </button>
            </div>
            <div class="wz-row">
              <button class="btn-primary" onclick={acknowledgeSnapshot}>
                I hold this copy — acknowledge
              </button>
            </div>
          {/if}
        {/if}
        {#if stepError && (step === "snapshot" || step === "acknowledge")}
          <p class="inline-error" role="alert">{stepError}</p>
        {/if}
        {#if step === "acknowledge" && stepError.includes("expired")}
          <div class="wz-row">
            <button class="btn-outline btn-sm" onclick={() => (showImport = true)}
              >Import a saved copy instead</button
            >
          </div>
        {/if}
      </section>
    {/if}

    <!-- Step 3: simulate (rewind only) -->
    {#if strategy === "rewind_then_restore" && (step === "simulate" || step === "configure" || step === "starting" || step === "done")}
      <section class="wz-card bk-reveal" style="--bk-step-index: 2">
        <h2 class="wz-card__title">3 · Preview the rewind</h2>
        {#if !simulation}
          <p class="wz-desc">Computing the compensating plan…</p>
          {#if stepError}<p class="inline-error" role="alert">{stepError}</p>{/if}
          {#if stepError.includes("can't be computed")}
            <button class="btn-outline btn-sm" onclick={backToProposal} disabled={leavingSession}>
              Pick Reconcile or Handpick
            </button>
          {/if}
        {:else}
          <p class="wz-desc">
            This reverses <strong>{simulation.rewind_hops} migrations</strong>.
            <span class="severity severity--{simulation.data_loss_estimate.risk}">
              data-loss risk: {simulation.data_loss_estimate.risk}
            </span>
          </p>
          {#if !simulation.projection_complete}
            <p class="inline-error" role="alert">
              Partial preview — not a guarantee. Reasons: {simulation.reason_codes.join(", ") ||
                "unspecified"}.
            </p>
          {/if}
          {#if simulation.data_loss_estimate.reason}
            <p class="wz-desc">{simulation.data_loss_estimate.reason}</p>
          {/if}
        {/if}
      </section>
    {/if}

    <!-- Step 4: configure + start -->
    {#if step === "configure" || step === "starting" || step === "done"}
      <section class="wz-card bk-reveal" style="--bk-step-index: 3">
        <h2 class="wz-card__title">4 · Confirm and apply</h2>
        {#if step === "done"}
          <div class="done-panel">
            <p class="done-panel__title">
              {sessionState === "aborted" ? "Restore cancelled" : "Restore executor finished"}
            </p>
            <p class="wz-desc">
              {#if sessionState === "aborted"}
                The live database was left unchanged.
              {:else}
                Confirm the result in the backup list — the source backup flips to
                <span class="mono">restored</span> once the write lands.
                {#if strategy === "handpick"}
                  If a table hit an unresolvable conflict, this session may be waiting on a decision
                  instead of finished — there is no status check for that from here. Use <strong
                    >Cancel restore</strong
                  > above to abandon it if so; there is no resume.
                {/if}
              {/if}
            </p>
            <div class="wz-row">
              <a class="btn-outline btn-sm" href="/w/{slug}/connections/{connId}/backups"
                >Back to backups</a
              >
              {#if sessionState !== "aborted"}
                <button class="btn-ghost btn-sm" onclick={backToProposal} disabled={leavingSession}
                  >Start over</button
                >
              {/if}
            </div>
          </div>
        {:else}
          <p class="wz-card__label">Conflict strategy (required)</p>
          <div class="strategy-options">
            {#each [["skip", "Skip conflicts"], ["overwrite", "Overwrite conflicts"]] as [val, label] (val)}
              <label
                class="strategy-option {conflictStrategy === val ? 'strategy-option--active' : ''}"
              >
                <input type="radio" bind:group={conflictStrategy} value={val} class="sr-only" />
                <div class="strategy-option__dot"></div>
                <span class="strategy-option__label">{label}</span>
              </label>
            {/each}
          </div>
          <p class="wz-desc">
            Per-row review lives in the direct-restore flow on the backup page — the wizard applies
            one strategy to every conflict.
          </p>
          {#if strategy === "handpick"}
            <p class="wz-card__label">Tables to restore ({selectedTables.length} selected)</p>
            {#if selectedTables.length > 100}
              <p class="inline-error" role="alert">
                Plans cap handpick tables — drop to 100 or fewer.
              </p>
            {/if}
            <div class="table-picks">
              {#each candidateTables as table (table)}
                <label class="table-pick">
                  <input
                    type="checkbox"
                    checked={selectedTables.includes(table)}
                    onchange={(e) =>
                      toggleTable(table, (e.currentTarget as HTMLInputElement).checked)}
                  />
                  <span class="mono">{table}</span>
                </label>
              {/each}
            </div>
          {/if}
          {#if reconOps.length > 0}
            <p class="wz-card__label">Reconciliation inputs</p>
            {#each reconOps as op (`${op.table}-${op.op}-${reconKey(op)}`)}
              <div class="recon-row">
                <p class="recon-row__op mono">
                  {op.table} · {op.op} · {reconKey(op)}
                  <span class="severity severity--{op.severity}">{op.severity}</span>
                </p>
                <p class="recon-row__sql">{op.preview_sql}</p>
                {#each op.requires_input as input (input)}
                  <label class="recon-field">
                    <span>{input} → {reconBucket(op, input)}</span>
                    <input
                      type="text"
                      class="recon-input mono"
                      value={reconValues[reconKey(op)] ?? ""}
                      oninput={(e) =>
                        (reconValues = {
                          ...reconValues,
                          [reconKey(op)]: (e.currentTarget as HTMLInputElement).value,
                        })}
                      placeholder={input === "cast_expression"
                        ? "bare type name, e.g. numeric(12,2)"
                        : "value"}
                    />
                  </label>
                {/each}
              </div>
            {/each}
          {/if}
          {#if stepError && step === "configure"}
            <p class="inline-error" role="alert">{stepError}</p>
          {/if}
          <div class="wz-row">
            <button class="btn-ghost btn-sm" onclick={backToProposal} disabled={leavingSession}
              >Back</button
            >
            <button
              class="btn-danger"
              onclick={startExecutor}
              disabled={!configureValid() || step === "starting"}
            >
              {#if step === "starting"}
                <span class="spin-xs spin-xs--white" aria-hidden="true"></span>
                Applying… ({jobStatus})
              {:else}
                Apply restore
              {/if}
            </button>
          </div>
        {/if}
      </section>
    {/if}
  {/if}
</div>

{#if showImport}
  <ImportBackupModal
    api={backupsApi}
    connectionId={connId}
    onClose={() => (showImport = false)}
    onImported={(newId) => {
      showImport = false;
      void goto(`/w/${slug}/connections/${connId}/backups/${newId}/restore`);
    }}
  />
{/if}

<style>
  .wz-page {
    max-width: 960px;
    margin: 0 auto;
    padding: 1.75rem 1.5rem;
    display: flex;
    flex-direction: column;
    gap: 1.25rem;
  }
  .breadcrumb {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    font-size: 0.8125rem;
    color: var(--text-muted);
  }
  .breadcrumb__link {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    color: var(--text-secondary);
    text-decoration: none;
  }
  .breadcrumb__link:hover {
    color: var(--brand);
  }
  .breadcrumb__sep {
    opacity: 0.4;
  }
  .breadcrumb__current {
    color: var(--text-primary);
    font-weight: 500;
  }
  .wz-header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 1rem;
    flex-wrap: wrap;
  }
  .wz-header__title {
    font-size: 1.5rem;
    font-weight: 700;
    color: var(--text-primary);
    margin: 0 0 3px;
    letter-spacing: -0.02em;
    font-family: var(--font-mono);
  }
  .wz-header__sub {
    font-size: 0.875rem;
    color: var(--text-muted);
    margin: 0;
  }
  .wz-header__right {
    display: flex;
    align-items: center;
    gap: 0.5rem;
  }
  .session-chip {
    font-family: var(--font-mono);
    font-size: 0.6875rem;
    font-weight: 600;
    color: var(--brand);
    background: var(--brand-subtle);
    border: 1px solid var(--brand-border);
    padding: 3px 9px;
    border-radius: 999px;
    white-space: nowrap;
  }
  .loading-state,
  .error-state {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.875rem;
    padding: 5rem 2rem;
    text-align: center;
    font-size: 0.875rem;
    color: var(--text-muted);
  }
  .spin {
    animation: bk-spin 1s linear infinite;
  }
  @keyframes bk-spin {
    to {
      transform: rotate(360deg);
    }
  }
  .wz-card {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-xl);
    padding: 1.25rem;
    display: flex;
    flex-direction: column;
    gap: 0.875rem;
  }
  .wz-card__title {
    font-size: 0.9375rem;
    font-weight: 700;
    color: var(--text-primary);
    margin: 0;
  }
  .wz-card__label {
    font-size: 0.75rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: var(--text-muted);
    margin: 0.5rem 0 0;
  }
  .wz-desc {
    font-size: 0.8125rem;
    color: var(--text-secondary);
    margin: 0;
    line-height: 1.5;
  }
  .wz-note {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    font-size: 0.8125rem;
    color: var(--text-secondary);
    margin: 0;
  }
  .wz-row {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    flex-wrap: wrap;
  }
  .mono {
    font-family: var(--font-mono);
  }
  .inline-error {
    font-size: 0.8125rem;
    color: var(--error);
    padding: 0.5rem 0.75rem;
    background: var(--error-subtle);
    border: 1px solid var(--error-border);
    border-radius: var(--radius-md);
    margin: 0;
  }
  .action-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
    gap: 0.625rem;
  }
  .action-card {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 0.375rem;
    padding: 0.875rem;
    background: var(--surface-subtle);
    border: 1.5px solid var(--border);
    border-radius: var(--radius-md);
    cursor: pointer;
    font-family: var(--font-sans);
    text-align: left;
    transition: border-color 0.15s;
  }
  .action-card:hover:not(:disabled) {
    border-color: var(--brand-border);
  }
  .action-card:disabled {
    opacity: 0.75;
    cursor: not-allowed;
  }
  .action-card__title {
    font-size: 0.875rem;
    font-weight: 700;
    color: var(--text-primary);
  }
  .action-card__reason {
    font-size: 0.75rem;
    color: var(--text-muted);
    line-height: 1.4;
  }
  .action-card__busy {
    font-size: 0.75rem;
    color: var(--brand);
    font-weight: 600;
  }
  .severity {
    font-size: 0.625rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    padding: 2px 7px;
    border-radius: 999px;
    border: 1px solid;
    white-space: nowrap;
  }
  .severity--safe {
    background: var(--bk-sev-safe-subtle);
    border-color: var(--bk-sev-safe-border);
    color: var(--bk-sev-safe);
  }
  .severity--lossy {
    background: var(--bk-sev-lossy-subtle);
    border-color: var(--bk-sev-lossy-border);
    color: var(--bk-sev-lossy);
  }
  .severity--destructive {
    background: var(--bk-sev-destructive-subtle);
    border-color: var(--bk-sev-destructive-border);
    color: var(--bk-sev-destructive);
  }
  .severity--none {
    display: none;
  }
  .sql-preview {
    font-family: var(--font-mono);
    font-size: 0.75rem;
    line-height: 1.7;
    color: var(--text-primary);
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    padding: 0.875rem 1rem;
    margin: 0;
    white-space: pre-wrap;
    word-break: break-word;
    max-height: 320px;
    overflow-y: auto;
  }
  .snapshot-meta {
    font-size: 0.8125rem;
    font-weight: 600;
    color: var(--text-secondary);
  }
  .snapshot-meta .urgent {
    color: var(--warning);
  }
  .strategy-options {
    display: flex;
    gap: 0.5rem;
    flex-wrap: wrap;
  }
  .strategy-option {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    padding: 0.625rem 0.875rem;
    background: var(--surface-subtle);
    border: 1.5px solid var(--border);
    border-radius: var(--radius-md);
    cursor: pointer;
    transition: border-color 0.15s;
  }
  .strategy-option--active {
    border-color: var(--brand);
    background: var(--brand-subtle);
  }
  .strategy-option__dot {
    width: 14px;
    height: 14px;
    border-radius: 50%;
    border: 1.5px solid var(--border-strong);
    flex-shrink: 0;
  }
  .strategy-option--active .strategy-option__dot {
    border-color: var(--brand);
    background: var(--brand);
    box-shadow: inset 0 0 0 3px var(--surface);
  }
  .strategy-option__label {
    font-size: 0.8125rem;
    font-weight: 600;
    color: var(--text-primary);
  }
  .table-picks {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(180px, 1fr));
    gap: 0.375rem;
    max-height: 220px;
    overflow-y: auto;
  }
  .table-pick {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    font-size: 0.75rem;
    color: var(--text-secondary);
    padding: 0.375rem 0.625rem;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    cursor: pointer;
  }
  .table-pick input {
    accent-color: var(--brand);
  }
  .recon-row {
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    padding: 0.75rem;
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
  }
  .recon-row__op {
    font-size: 0.75rem;
    font-weight: 600;
    color: var(--text-primary);
    margin: 0;
    display: flex;
    align-items: center;
    gap: 0.5rem;
    flex-wrap: wrap;
  }
  .recon-row__sql {
    font-family: var(--font-mono);
    font-size: 0.6875rem;
    color: var(--text-muted);
    margin: 0;
  }
  .recon-field {
    display: flex;
    flex-direction: column;
    gap: 4px;
    font-size: 0.75rem;
    color: var(--text-secondary);
  }
  .recon-input {
    padding: 0.4375rem 0.625rem;
    font-size: 0.8125rem;
    color: var(--text-primary);
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    outline: none;
  }
  .recon-input:focus {
    border-color: var(--brand);
  }
  .done-panel {
    display: flex;
    flex-direction: column;
    gap: 0.625rem;
  }
  .done-panel__title {
    font-size: 1rem;
    font-weight: 700;
    color: var(--success);
    margin: 0;
  }
  .btn-outline {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 0.4375rem 0.875rem;
    background: var(--surface);
    color: var(--text-secondary);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    font-size: 0.8125rem;
    font-weight: 500;
    cursor: pointer;
    font-family: var(--font-sans);
    text-decoration: none;
    white-space: nowrap;
  }
  .btn-outline:hover:not(:disabled) {
    border-color: var(--border-strong);
    color: var(--text-primary);
  }
  .btn-outline:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
  .btn-ghost {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 0.4375rem 0.875rem;
    background: none;
    color: var(--text-secondary);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    font-size: 0.8125rem;
    font-weight: 500;
    cursor: pointer;
    font-family: var(--font-sans);
  }
  .btn-ghost:hover {
    color: var(--text-primary);
  }
  .btn-ghost:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
  .btn-primary {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 0.5rem 1rem;
    background: var(--brand);
    color: #fff;
    border: none;
    border-radius: var(--radius-md);
    font-size: 0.8125rem;
    font-weight: 600;
    cursor: pointer;
    font-family: var(--font-sans);
    white-space: nowrap;
  }
  .btn-primary:hover:not(:disabled) {
    background: var(--brand-hover);
  }
  .btn-primary:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
  .btn-danger {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 0.5rem 1rem;
    background: var(--error);
    color: #fff;
    border: none;
    border-radius: var(--radius-md);
    font-size: 0.8125rem;
    font-weight: 600;
    cursor: pointer;
    font-family: var(--font-sans);
  }
  .btn-danger:hover:not(:disabled) {
    filter: brightness(1.08);
  }
  .btn-danger:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
  .btn-danger-ghost {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 0.4375rem 0.875rem;
    color: var(--error);
    border: 1px solid var(--error-border);
    border-radius: var(--radius-md);
    font-size: 0.8125rem;
    font-weight: 500;
    cursor: pointer;
    font-family: var(--font-sans);
    background: var(--error-subtle);
  }
  .btn-danger-ghost:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
  .btn-sm {
    font-size: 0.75rem;
    padding: 4px 10px;
  }
  .spin-xs {
    display: inline-block;
    width: 12px;
    height: 12px;
    border: 1.5px solid var(--border-strong);
    border-top-color: var(--brand);
    border-radius: 50%;
    animation: bk-spin 0.6s linear infinite;
  }
  .spin-xs--white {
    border-color: rgba(255, 255, 255, 0.3);
    border-top-color: #fff;
  }
  .sr-only {
    position: absolute;
    width: 1px;
    height: 1px;
    padding: 0;
    margin: -1px;
    overflow: hidden;
    clip: rect(0, 0, 0, 0);
    white-space: nowrap;
    border: 0;
  }
  @media (max-width: 640px) {
    .wz-page {
      padding: 1rem;
    }
    .wz-header {
      flex-direction: column;
    }
  }
</style>
