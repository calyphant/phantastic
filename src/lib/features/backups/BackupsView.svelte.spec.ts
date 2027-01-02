import { http, HttpResponse } from "msw";
import { afterEach, describe, expect, it, vi } from "vitest";
import { render } from "vitest-browser-svelte";
import {
  BACKUP_ID,
  backupDetailResponse,
  backupHealthResponse,
  backupListResponse,
  completedBackupItem,
  CONNECTION_ID,
  pendingBackupItem,
  restoreSessionListResponse,
  scheduleResponse,
  storageConfigState,
} from "#lib/testing/api/fixtures/backups.ts";
import { handle, op, sessionFresh } from "#lib/testing/api/handlers.ts";
import { worker } from "#lib/testing/api/worker.ts";
import BackupsFixture from "./backups.fixture.svelte";

const WS = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const completedOnlyList = { ...backupListResponse, backups: [completedBackupItem], total: 1 };

afterEach(() => {
  vi.useRealTimers();
});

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

  it("gates restore sessions query on restore.read for viewers", async () => {
    let sessionsFetched = false;
    worker.use(
      sessionFresh(),
      handle(op.listBackupsApiV1BackupsConnectionIdGet, () => completedOnlyList),
      handle(op.listRestoreSessionsEndpointApiV1BackupsConnectionIdRestoreSessionsGet, () => {
        sessionsFetched = true;
        return restoreSessionListResponse;
      }),
      http.get("*/api/v1/backups/*/schedule", () => HttpResponse.json(scheduleResponse))
    );

    const screen = await render(BackupsFixture, {
      workspaceId: WS,
      connectionId: CONNECTION_ID,
      connectionName: "prod-pg",
      role: "viewer",
      guest: false,
      impersonating: false,
      tier: "business",
      initialBackups: completedOnlyList,
      initialSessions: null,
      initialSchedule: scheduleResponse,
      storageConfig: null,
      loadedAt: Date.now(),
    });

    await expect.element(screen.getByTestId(`backup-row-${BACKUP_ID}`)).toBeVisible();
    expect(sessionsFetched).toBe(false);
    expect(screen.container.querySelector('[data-testid="restore-sessions-error"]')).toBeNull();
  });

  it("renders error state with retry when restore sessions query fails", async () => {
    worker.use(
      sessionFresh(),
      handle(op.listBackupsApiV1BackupsConnectionIdGet, () => completedOnlyList),
      handle(
        op.listRestoreSessionsEndpointApiV1BackupsConnectionIdRestoreSessionsGet,
        () =>
          HttpResponse.json(
            { code: "INTERNAL_ERROR", error: "Restore sessions unavailable." },
            { status: 500 }
          ) as never
      ),
      http.get("*/api/v1/backups/*/schedule", () => HttpResponse.json(scheduleResponse))
    );

    const screen = await render(BackupsFixture, {
      workspaceId: WS,
      connectionId: CONNECTION_ID,
      connectionName: "prod-pg",
      role: "editor",
      guest: false,
      impersonating: false,
      tier: "business",
      initialBackups: completedOnlyList,
      initialSessions: null,
      initialSchedule: scheduleResponse,
      storageConfig: null,
      loadedAt: Date.now(),
    });

    await expect.element(screen.getByTestId("restore-sessions-error")).toBeVisible();
  });

  it("paginates with offset while keeping limit bounded to 50", async () => {
    const requests: Array<{ limit: string | null; offset: string | null }> = [];
    const page1 = {
      backups: [completedBackupItem],
      total: 2,
      limit: 50,
      offset: 0,
    };
    const page2 = {
      backups: [{ ...completedBackupItem, id: "backup-page-2", label: "second-page-backup" }],
      total: 2,
      limit: 50,
      offset: 1,
    };

    worker.use(
      sessionFresh(),
      handle(op.listBackupsApiV1BackupsConnectionIdGet, ({ request }) => {
        const url = new URL(request.url);
        const limit = url.searchParams.get("limit");
        const offset = url.searchParams.get("offset");
        requests.push({ limit, offset });
        return offset === "0" ? page1 : page2;
      }),
      handle(op.listRestoreSessionsEndpointApiV1BackupsConnectionIdRestoreSessionsGet, () => ({
        sessions: [],
      })),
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
      initialBackups: page1,
      initialSessions: { sessions: [] },
      initialSchedule: scheduleResponse,
      storageConfig: null,
      loadedAt: Date.now(),
    });

    await screen.getByTestId("backups-load-more-btn").click();
    await expect.element(screen.getByTestId("backup-row-backup-page-2")).toBeVisible();
    for (const req of requests) {
      expect(Number(req.limit)).toBeLessThanOrEqual(200);
      expect(Number(req.limit)).toBe(50);
    }
    expect(requests.some((req) => req.offset === "1")).toBe(true);
  });

  it("shows poll timeout alert after max ticks and clears timer on unmount", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    const pendingList = { ...backupListResponse, backups: [pendingBackupItem], total: 1 };
    let listRequests = 0;

    worker.use(
      sessionFresh(),
      handle(op.listBackupsApiV1BackupsConnectionIdGet, () => {
        listRequests += 1;
        return pendingList;
      }),
      handle(op.listRestoreSessionsEndpointApiV1BackupsConnectionIdRestoreSessionsGet, () => ({
        sessions: [],
      })),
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
      initialBackups: pendingList,
      initialSessions: { sessions: [] },
      initialSchedule: scheduleResponse,
      storageConfig: null,
      loadedAt: Date.now(),
    });

    await vi.advanceTimersByTimeAsync(61 * 5_000);
    await expect.element(screen.getByTestId("backups-poll-timeout-alert")).toBeVisible();

    const requestsAfterTimeout = listRequests;
    await screen.unmount();
    await vi.advanceTimersByTimeAsync(30_000);
    expect(listRequests).toBe(requestsAfterTimeout);
  });
});
