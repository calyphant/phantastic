import { HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { render } from "vitest-browser-svelte";
import { preRestoreSnapshotLabel } from "#lib/domain/backups/backup.ts";
import {
  BACKUP_ID,
  backupDetailResponse,
  CONNECTION_ID,
  RESTORE_SESSION_ID,
  restoreJobQueuedResponse,
  restoreJobResponse,
  restoreProposalResponse,
  restoreSessionResponse,
} from "#lib/testing/api/fixtures/backups.ts";
import { readWriteConnection } from "#lib/testing/api/fixtures/connections.ts";
import { handle, op, sessionFresh } from "#lib/testing/api/handlers.ts";
import { worker } from "#lib/testing/api/worker.ts";
import RestoreFixture from "./restore.fixture.svelte";

const WS = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

describe("RestoreWizard", () => {
  it("runs preflight, stages & SHA-256 hashes pre-restore snapshot, and handles 503 lease conflict", async () => {
    const snapLabel = preRestoreSnapshotLabel(RESTORE_SESSION_ID);
    let ackedSha256 = "";
    const downloadedParts: string[] = [];

    worker.use(
      sessionFresh(),
      handle(
        op.preflightRestoreSessionEndpointApiV1BackupsRestoreSessionsRestoreSessionIdPreflightPost,
        () => restoreJobQueuedResponse
      ),
      handle(op.getRestoreJobStatusApiV1BackupsRestoreJobIdStatusGet, () => restoreJobResponse),
      handle(op.getRestoreSessionEndpointApiV1BackupsRestoreSessionsRestoreSessionIdGet, () => ({
        ...restoreSessionResponse,
        state: "preflighted" as const,
      })),
      handle(
        op.stagePreRestoreSnapshotEndpointApiV1BackupsRestoreSessionsRestoreSessionIdSnapshotPost,
        () => ({ ...restoreSessionResponse, state: "snapshot_staged" as const })
      ),
      handle(op.listBackupsApiV1BackupsConnectionIdGet, () => ({
        backups: [
          {
            ...backupDetailResponse,
            id: "snap-1",
            label: snapLabel,
            format: "sql" as const,
            part_count: 2,
          },
        ],
        total: 1,
        limit: 50,
        offset: 0,
      })),
      handle(op.downloadBackupApiV1BackupsConnectionIdBackupIdDownloadGet, ({ request }) => {
        const part = new URL(request.url).searchParams.get("part") ?? "";
        downloadedParts.push(part);
        const chunk = part === "1" ? "ab" : part === "2" ? "c" : "";
        return new Response(new TextEncoder().encode(chunk), {
          status: 200,
          headers: {
            "content-type": "application/gzip",
            "content-disposition": `attachment; filename="snap_${part}.gz"`,
          },
        }) as never;
      }),
      handle(
        op.acknowledgePreRestoreSnapshotEndpointApiV1BackupsRestoreSessionsRestoreSessionIdSnapshotAckPost,
        async ({ request }) => {
          const body = (await request.json()) as { sha256: string };
          ackedSha256 = body.sha256;
          return { ...restoreSessionResponse, state: "snapshot_downloaded" as const };
        }
      ),
      handle(
        op.startRestoreSessionEndpointApiV1BackupsRestoreSessionsRestoreSessionIdStartPost,
        () =>
          HttpResponse.json(
            { code: "RESTORE_LEASE_UNAVAILABLE", error: "Restore lease held." },
            { status: 503 }
          ) as never
      )
    );

    const screen = await render(RestoreFixture, {
      workspaceId: WS,
      connection: { ...readWriteConnection, id: CONNECTION_ID },
      backup: { ...backupDetailResponse, id: BACKUP_ID },
      initialProposal: restoreProposalResponse,
      initialSession: restoreSessionResponse,
      policy: null,
      role: "admin",
      guest: false,
      impersonating: false,
    });

    await expect.element(screen.getByTestId("start-restore-btn")).toBeDisabled();

    await screen.getByTestId("run-preflight-btn").click();
    await expect
      .element(screen.getByTestId("preflight-result"))
      .toHaveTextContent("No row conflicts");

    await screen.getByTestId("stage-download-snapshot-btn").click();
    await expect
      .element(screen.getByTestId("snapshot-verification-info"))
      .toHaveTextContent("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
    expect(downloadedParts).toEqual(["1", "2"]);

    await screen.getByTestId("ack-snapshot-btn").click();
    await expect
      .poll(() => ackedSha256)
      .toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");

    await screen.getByTestId("start-restore-btn").click();
    await expect.element(screen.getByTestId("restore-refusal-alert")).toBeVisible();
  });

  it("renders RiskBadge for destructive/lossy/null severities and omits badge for null", async () => {
    const screen = await render(RestoreFixture, {
      workspaceId: WS,
      connection: { ...readWriteConnection, id: CONNECTION_ID },
      backup: { ...backupDetailResponse, id: BACKUP_ID },
      initialProposal: {
        ...restoreProposalResponse,
        actions: [
          { action: "handpick", status: "ready", code: null, max_severity: null, reason: null },
          {
            action: "diff_and_reconcile",
            status: "ready",
            code: null,
            max_severity: "lossy",
            reason: null,
          },
          {
            action: "rewind_then_restore",
            status: "ready",
            code: null,
            max_severity: "destructive",
            reason: null,
          },
        ],
      },
      initialSession: null,
      policy: null,
      role: "admin",
      guest: false,
      impersonating: false,
    });

    const badges = Array.from(screen.container.querySelectorAll('[data-slot="risk-badge"]')).map(
      (el) => el.textContent?.trim()
    );
    expect(badges).toEqual(["Risky", "Destructive"]);
  });

  it("gates rewind preflight, lossy diff_and_reconcile, and recreate-tables on backups.admin", async () => {
    const screen = await render(RestoreFixture, {
      workspaceId: WS,
      connection: { ...readWriteConnection, id: CONNECTION_ID },
      backup: { ...backupDetailResponse, id: BACKUP_ID },
      initialProposal: {
        ...restoreProposalResponse,
        actions: [
          { action: "handpick", status: "ready", code: null, max_severity: "safe", reason: null },
          {
            action: "diff_and_reconcile",
            status: "ready",
            code: null,
            max_severity: "lossy",
            reason: null,
          },
          {
            action: "rewind_then_restore",
            status: "ready",
            code: null,
            max_severity: "safe",
            reason: null,
          },
        ],
      },
      initialSession: {
        ...restoreSessionResponse,
        strategy: "rewind_then_restore" as const,
        state: "preflighted" as const,
      },
      policy: null,
      role: "editor",
      guest: false,
      impersonating: false,
    });

    await expect.element(screen.getByTestId("run-preflight-btn")).toBeDisabled();
    await expect.element(screen.getByTestId("simulate-rewind-btn")).toBeDisabled();
    await expect.element(screen.getByTestId("start-restore-btn")).toBeDisabled();
  });

  it("uses classified.missingTables on RESTORE_TABLE_MISSING_LIVE and enforces FSM/reconciliation start gates", async () => {
    worker.use(
      sessionFresh(),
      handle(op.getSchemaEpochsApiV1SchemaConnectionIdSchemaEpochsGet, () => ({
        schema_name: "public",
        schema_epoch: 7,
        object_schema_epochs: [],
      })),
      handle(
        op.startRestoreSessionEndpointApiV1BackupsRestoreSessionsRestoreSessionIdStartPost,
        () =>
          HttpResponse.json(
            {
              code: "RESTORE_TABLE_MISSING_LIVE",
              error: "Table missing on live database.",
              detail: {
                code: "RESTORE_TABLE_MISSING_LIVE",
                missing_tables: ["public.invoices"],
              },
            },
            { status: 409 }
          ) as never
      )
    );

    const screen = await render(RestoreFixture, {
      workspaceId: WS,
      connection: { ...readWriteConnection, id: CONNECTION_ID },
      backup: { ...backupDetailResponse, id: BACKUP_ID },
      initialProposal: restoreProposalResponse,
      initialSession: {
        ...restoreSessionResponse,
        strategy: "handpick" as const,
        state: "preflighted" as const,
      },
      initialSchemaEpoch: 7,
      policy: null,
      role: "admin",
      guest: false,
      impersonating: false,
    });

    await screen.getByTestId("start-restore-btn").click();
    await expect
      .element(screen.getByTestId("recreate-tables-card"))
      .toHaveTextContent("public.invoices");
  });

  it("disables Start Restore when delta operations require reconciliation input", async () => {
    const screen = await render(RestoreFixture, {
      workspaceId: WS,
      connection: { ...readWriteConnection, id: CONNECTION_ID },
      backup: { ...backupDetailResponse, id: BACKUP_ID },
      initialProposal: {
        ...restoreProposalResponse,
        schema_delta: {
          ...restoreProposalResponse.schema_delta,
          operations: [
            {
              op: "add_column",
              table: "public.orders",
              target: {
                column: {
                  name: "note",
                  data_type: "text",
                  default: null,
                  comment: null,
                  element_type: null,
                  is_array: false,
                  is_primary_key: false,
                  nullable: false,
                },
              },
              preview_sql: "ALTER TABLE public.orders ADD COLUMN note text NOT NULL;",
              requires_input: ["default_value"],
              reversible: true,
              severity: "lossy",
            },
          ],
        },
      },
      initialSession: {
        ...restoreSessionResponse,
        strategy: "diff_and_reconcile" as const,
        state: "preflighted" as const,
      },
      policy: null,
      role: "admin",
      guest: false,
      impersonating: false,
    });

    await expect.element(screen.getByTestId("restore-reconcile-input-alert")).toBeVisible();
    await expect.element(screen.getByTestId("start-restore-btn")).toBeDisabled();
  });

  it("renders needs_decision conflict actions and handpick table picker", async () => {
    const screen = await render(RestoreFixture, {
      workspaceId: WS,
      connection: { ...readWriteConnection, id: CONNECTION_ID },
      backup: { ...backupDetailResponse, id: BACKUP_ID },
      initialProposal: restoreProposalResponse,
      initialSession: { ...restoreSessionResponse, state: "needs_decision" as const },
      policy: null,
      role: "admin",
      guest: false,
      impersonating: false,
    });

    await expect.element(screen.getByTestId("restore-needs-decision-alert")).toBeVisible();
    await expect.element(screen.getByTestId("handpick-tables-picker")).toBeVisible();
  });

  it("renders recovery_required diagnostics, keeps Abort enabled, and disables action controls", async () => {
    const screen = await render(RestoreFixture, {
      workspaceId: WS,
      connection: { ...readWriteConnection, id: CONNECTION_ID },
      backup: { ...backupDetailResponse, id: BACKUP_ID },
      initialProposal: restoreProposalResponse,
      initialSession: {
        ...restoreSessionResponse,
        state: "recovery_required" as const,
        failure_code: "APPLY_INTERRUPTED",
        failure_detail: "Connection dropped mid-restore.",
      },
      policy: null,
      role: "admin",
      guest: false,
      impersonating: false,
    });

    await expect.element(screen.getByTestId("restore-recovery-alert")).toBeVisible();
    await expect
      .element(screen.getByTestId("restore-failure-diagnostic"))
      .toHaveTextContent("APPLY_INTERRUPTED: Connection dropped mid-restore.");
    await expect.element(screen.getByTestId("abort-restore-btn")).toBeEnabled();
    await expect.element(screen.getByTestId("run-preflight-btn")).toBeDisabled();
    await expect.element(screen.getByTestId("start-restore-btn")).toBeDisabled();
  });
});
