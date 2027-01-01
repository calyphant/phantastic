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
          },
        ],
        total: 1,
        limit: 50,
        offset: 0,
      })),
      handle(
        op.downloadBackupApiV1BackupsConnectionIdBackupIdDownloadGet,
        () =>
          new Response(new TextEncoder().encode("abc"), {
            status: 200,
            headers: {
              "content-type": "application/gzip",
              "content-disposition": 'attachment; filename="snap.gz"',
            },
          }) as never
      ),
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

    await screen.getByTestId("run-preflight-btn").click();
    await expect
      .element(screen.getByTestId("preflight-result"))
      .toHaveTextContent("No row conflicts");

    await screen.getByTestId("stage-download-snapshot-btn").click();
    await expect
      .element(screen.getByTestId("snapshot-verification-info"))
      .toHaveTextContent("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");

    await screen.getByTestId("ack-snapshot-btn").click();
    await expect
      .poll(() => ackedSha256)
      .toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");

    await screen.getByTestId("start-restore-btn").click();
    await expect.element(screen.getByTestId("restore-refusal-alert")).toBeVisible();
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

  it("renders recovery_required support link and disables controls", async () => {
    const screen = await render(RestoreFixture, {
      workspaceId: WS,
      connection: { ...readWriteConnection, id: CONNECTION_ID },
      backup: { ...backupDetailResponse, id: BACKUP_ID },
      initialProposal: restoreProposalResponse,
      initialSession: { ...restoreSessionResponse, state: "recovery_required" as const },
      policy: null,
      role: "admin",
      guest: false,
      impersonating: false,
    });

    await expect.element(screen.getByTestId("restore-recovery-alert")).toBeVisible();
    await expect.element(screen.getByTestId("run-preflight-btn")).toBeDisabled();
    await expect.element(screen.getByTestId("start-restore-btn")).toBeDisabled();
  });
});
