import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { render } from "vitest-browser-svelte";
import {
  BACKUP_ID,
  backupDetailResponse,
  backupHealthResponse,
  backupListResponse,
  completedBackupItem,
  CONNECTION_ID,
  restoreSessionListResponse,
  scheduleResponse,
  storageConfigState,
} from "#lib/testing/api/fixtures/backups.ts";
import { handle, op, sessionFresh } from "#lib/testing/api/handlers.ts";
import { worker } from "#lib/testing/api/worker.ts";
import BackupsFixture from "./backups.fixture.svelte";

const WS = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const completedOnlyList = { ...backupListResponse, backups: [completedBackupItem], total: 1 };

describe("BackupsView", () => {
  it("disables Create backup while another backup is pending", async () => {
    worker.use(
      sessionFresh(),
      handle(op.listBackupsApiV1BackupsConnectionIdGet, () => backupListResponse),
      handle(
        op.listRestoreSessionsEndpointApiV1BackupsConnectionIdRestoreSessionsGet,
        () => restoreSessionListResponse
      ),
      http.get("*/api/v1/backups/*/schedule", () => HttpResponse.json(scheduleResponse))
    );

    const screen = await render(BackupsFixture, {
      workspaceId: WS,
      connectionId: CONNECTION_ID,
      connectionName: "prod-pg",
      role: "admin",
      guest: false,
      impersonating: false,
      tier: "business",
      initialBackups: backupListResponse,
      initialSessions: restoreSessionListResponse,
      initialSchedule: scheduleResponse,
      storageConfig: storageConfigState,
      loadedAt: Date.now(),
    });

    await expect.element(screen.getByTestId("open-create-backup-btn")).toBeDisabled();
  });

  it("renders list, active restore banner, external storage notice, and admission 409 deletions", async () => {
    worker.use(
      sessionFresh(),
      handle(op.listBackupsApiV1BackupsConnectionIdGet, () => completedOnlyList),
      handle(
        op.listRestoreSessionsEndpointApiV1BackupsConnectionIdRestoreSessionsGet,
        () => restoreSessionListResponse
      ),
      handle(op.getBackupApiV1BackupsConnectionIdBackupIdGet, () => backupDetailResponse),
      handle(
        op.getBackupHealthApiV1BackupsConnectionIdBackupIdHealthGet,
        () => backupHealthResponse
      ),
      handle(op.createBackupEndpointApiV1BackupsConnectionIdPost, () =>
        HttpResponse.json(
          {
            code: "EXTERNAL_STORAGE_LIMIT_EXCEEDED",
            error: "Managed pool full.",
            detail: {
              code: "EXTERNAL_STORAGE_LIMIT_EXCEEDED",
              suggested_deletions: [{ backup_id: BACKUP_ID, label: "pre-deploy-2026-12-30" }],
            },
          },
          { status: 409 }
        )
      ),
      http.get("*/api/v1/backups/*/schedule", () => HttpResponse.json(scheduleResponse))
    );

    const screen = await render(BackupsFixture, {
      workspaceId: WS,
      connectionId: CONNECTION_ID,
      connectionName: "prod-pg",
      role: "admin",
      guest: false,
      impersonating: false,
      tier: "business",
      initialBackups: completedOnlyList,
      initialSessions: restoreSessionListResponse,
      initialSchedule: scheduleResponse,
      storageConfig: storageConfigState,
      loadedAt: Date.now(),
    });

    await expect.element(screen.getByTestId("backups-external-storage-banner")).toBeVisible();
    await expect.element(screen.getByTestId("open-restore-sessions-banner")).toBeVisible();
    await expect.element(screen.getByTestId(`backup-row-${BACKUP_ID}`)).toBeVisible();

    await screen.getByTestId("open-create-backup-btn").click();
    await screen.getByTestId("create-backup-submit").click();
    await expect
      .element(screen.getByTestId("create-backup-error"))
      .toHaveTextContent("Managed pool full.");
    await screen.getByTestId("highlight-suggested-deletions").click();
    await expect
      .element(screen.getByTestId(`backup-row-${BACKUP_ID}`))
      .toHaveClass(/bg-warning-subtle/);
  });
});
