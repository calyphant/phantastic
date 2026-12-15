import { HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import {
  addApprovalComment,
  adoptDrift,
  applyAll,
  applyMigration,
  applyRewind,
  cancelApproval,
  cancelDelivery,
  createApiClient,
  createApplyWindow,
  createMigration,
  deadLetterDelivery,
  deleteApplyWindow,
  deleteMigration,
  explainConflicts,
  exportMigration,
  getApplyStatus,
  getApprovalStatus,
  getConflictDiff,
  getDiagnostics,
  getGovernancePolicy,
  getMigration,
  getPendingConflicts,
  historyDiff,
  listApplyWindows,
  listApprovalComments,
  listApprovalRequests,
  listCompletedBackups,
  listDeliveries,
  listEvents,
  listForceAudits,
  listMigrations,
  planRewind,
  putGovernancePolicy,
  requestApproval,
  resolveConflict,
  retryDelivery,
  reviewApproval,
  rollbackMigration,
  rollbackTo,
  simulateRewind,
  simulateRollbackTo,
  splitMigration,
  suggestRenameResolution,
  updateApplyWindow,
  updateEventRetention,
  updateForceAuditRetention,
  validateMigration,
  verifyEvents,
  type Client,
} from "#lib/api/index.ts";
import {
  conflictReport,
  leaseHeld,
  migrationId,
  migrationRow,
  timelinePage,
} from "#lib/testing/api/fixtures/migrations.ts";
import { governancePolicy } from "#lib/testing/api/fixtures/schema.ts";
import { CONNECTION_ID } from "#lib/testing/api/fixtures/tables.ts";
import { workspaces } from "#lib/testing/api/fixtures/teams.ts";
import { handle, op, problem } from "#lib/testing/api/handlers.ts";
import { server } from "#lib/testing/api/server.ts";

// Phase 6 tasks 4 to 6 and 8: every migrations wrapper sends its generated shape to its route and
// reads its generated answer. Sent bodies are captured and compared; the apply and revert writes
// return their answer, success or refusal, unthrown (D10).

const client = createApiClient({ baseUrl: "http://api.test" });
const MIG = migrationId(206);
const KEY = "11111111-2222-4333-8444-555555555555";

type Seen = { body: unknown; query: string; params: Record<string, unknown> };

/** Answer `operation` with `answer` and record what was sent. */
function capture<T>(operation: Parameters<typeof handle>[0], answer: T | Response) {
  const seen: Seen = { body: undefined, query: "", params: {} };
  server.use(
    handle(operation, async ({ request, params }) => {
      seen.query = new URL(request.url).search;
      seen.params = params;
      const text = await request.text();
      seen.body = text ? JSON.parse(text) : undefined;
      return answer as never;
    })
  );
  return seen;
}

describe("migrations reads (task 4)", () => {
  it("getGovernancePolicy asks for the effective policy with no environment", async () => {
    const seen = capture(
      op.getMigrationGovernancePolicyApiV1MigrationsConnectionIdGovernancePolicyGet,
      {
        policy: null,
        effective_policy: governancePolicy,
        requested_scope: {
          scope_kind: "connection" as const,
          connection_id: CONNECTION_ID,
          workspace_id: workspaces.owner.id,
        },
      }
    );
    const read = await getGovernancePolicy(client, CONNECTION_ID);
    expect(read.effective_policy?.review_required_risk_levels).toEqual([
      "destructive",
      "security_sensitive",
    ]);
    expect(seen.query).toBe("?include_effective=true");
    expect(seen.params.connection_id).toBe(CONNECTION_ID);
  });

  it("listMigrations pages with limit and offset, names a table, and never sends applied", async () => {
    const seen = capture(op.listMigrationsApiV1MigrationsConnectionIdGet, timelinePage(100, 100));
    const rows = await listMigrations(client, CONNECTION_ID, { limit: 100, offset: 100 });
    expect(rows).toHaveLength(100);
    expect(rows[0]?.order_index).toBe(101);
    expect(seen.query).toBe("?limit=100&offset=100");

    const filtered = capture(op.listMigrationsApiV1MigrationsConnectionIdGet, []);
    await listMigrations(client, CONNECTION_ID, { limit: 100, offset: 0, tableName: "orders" });
    expect(filtered.query).toBe("?limit=100&offset=0&table_name=orders");
  });

  it.each([
    [
      "getMigration",
      op.getMigrationApiV1MigrationsConnectionIdMigrationIdGet,
      migrationRow(206),
      (c: Client) => getMigration(c, CONNECTION_ID, MIG),
    ],
    [
      "getApplyStatus",
      op.getApplyStatusApiV1MigrationsConnectionIdApplyStatusGet,
      leaseHeld,
      (c: Client) => getApplyStatus(c, CONNECTION_ID),
    ],
    [
      "getPendingConflicts",
      op.getPendingConflictsApiV1MigrationsConnectionIdConflictsGet,
      conflictReport,
      (c: Client) => getPendingConflicts(c, CONNECTION_ID),
    ],
    [
      "exportMigration",
      op.exportMigrationApiV1MigrationsConnectionIdMigrationIdExportGet,
      { content: "-- up", filename: "m.sql", format: "sql" },
      (c: Client) => exportMigration(c, CONNECTION_ID, MIG),
    ],
    [
      "getDiagnostics",
      op.getMigrationRolloutDiagnosticsApiV1MigrationsConnectionIdAdminDiagnosticsGet,
      { status: "ok", total_findings: 0, checks: [] },
      (c: Client) => getDiagnostics(c, CONNECTION_ID),
    ],
  ] as const)("%s returns the answer as sent", async (_name, operation, answer, call) => {
    capture(operation, answer);
    expect(await call(client)).toEqual(answer);
  });

  it("getConflictDiff names its schema", async () => {
    const seen = capture(
      op.getMigrationConflictDiffApiV1MigrationsConnectionIdMigrationIdConflictDiffGet,
      {} as never
    );
    await getConflictDiff(client, CONNECTION_ID, MIG, "sales");
    expect(seen.query).toBe("?schema_name=sales");
    expect(seen.params.migration_id).toBe(MIG);
  });

  it.each([
    [
      "listApprovalRequests",
      op.listMigrationApprovalRequestsApiV1MigrationsConnectionIdApprovalRequestsGet,
      (c: Client) =>
        listApprovalRequests(c, CONNECTION_ID, { status: "pending", limit: 25, offset: 0 }),
      "?status=pending&limit=25&offset=0",
    ],
    [
      "listApprovalComments",
      op.listMigrationApprovalCommentsApiV1MigrationsConnectionIdMigrationIdApprovalCommentsGet,
      (c: Client) => listApprovalComments(c, CONNECTION_ID, MIG, { limit: 50 }),
      "?limit=50",
    ],
    [
      "listApplyWindows",
      op.listMigrationApplyWindowsApiV1MigrationsConnectionIdApplyWindowsGet,
      (c: Client) => listApplyWindows(c, CONNECTION_ID, { limit: 100 }),
      "?limit=100",
    ],
    [
      "listForceAudits",
      op.listMigrationForceAuditsApiV1MigrationsConnectionIdForceAuditsGet,
      (c: Client) => listForceAudits(c, CONNECTION_ID, { risk_level: "destructive" }),
      "?risk_level=destructive",
    ],
    [
      "listEvents",
      op.listMigrationGovernanceEventsApiV1MigrationsConnectionIdEventsGet,
      (c: Client) => listEvents(c, CONNECTION_ID, { migration_id: MIG }),
      `?migration_id=${MIG}`,
    ],
    [
      "listDeliveries",
      op.listMigrationNotificationsApiV1MigrationsConnectionIdNotificationsGet,
      (c: Client) => listDeliveries(c, CONNECTION_ID, { status: "failed" }),
      "?status=failed",
    ],
  ] as const)("%s sends its filters", async (_name, operation, call, query) => {
    const seen = capture(operation, {} as never);
    await call(client);
    expect(seen.query).toBe(query);
  });

  it("getApprovalStatus and verifyEvents read their routes", async () => {
    const status = capture(
      op.getMigrationApprovalStatusApiV1MigrationsConnectionIdMigrationIdApprovalStatusGet,
      {} as never
    );
    await getApprovalStatus(client, CONNECTION_ID, MIG);
    expect(status.params.migration_id).toBe(MIG);
    const verify = capture(
      op.verifyMigrationGovernanceEventsApiV1MigrationsConnectionIdEventsVerifyGet,
      { verified: true, events_checked: 3, breaks: [] } as never
    );
    expect(await verifyEvents(client, CONNECTION_ID)).toMatchObject({ verified: true });
    expect(verify.params.connection_id).toBe(CONNECTION_ID);
  });

  it("needs the path ids at compile time", () => {
    // @ts-expect-error the migration id is required.
    const call = () => getMigration(client, CONNECTION_ID);
    expect(typeof call).toBe("function");
  });
});

describe("migrations writes (task 5)", () => {
  it("createMigration sends neither skip flag, even from an untyped caller", async () => {
    const seen = capture(op.createMigrationApiV1MigrationsConnectionIdPost, migrationRow(1));
    const body = { label: "Add note", up_sql: "SELECT 1;", down_sql: null, generated_by: "manual" };
    await createMigration(client, CONNECTION_ID, {
      ...body,
      ...({ skip_validation: true, skip_conflict_check: true } as object),
    });
    expect(seen.body).toEqual(body);
  });

  it("createMigration cannot be given a skip flag at compile time", () => {
    const call = () =>
      createMigration(client, CONNECTION_ID, {
        label: "x",
        up_sql: "SELECT 1;",
        // @ts-expect-error the server's validation always runs (D18).
        skip_validation: true,
      });
    expect(typeof call).toBe("function");
  });

  it.each([
    [
      "validateMigration",
      op.validateMigrationApiV1MigrationsConnectionIdValidatePost,
      (c: Client) => validateMigration(c, CONNECTION_ID, { up_sql: "SELECT 1;" }),
      { up_sql: "SELECT 1;" },
    ],
    [
      "splitMigration",
      op.splitMigrationApiV1MigrationsConnectionIdMigrationIdSplitPost,
      (c: Client) =>
        splitMigration(c, CONNECTION_ID, MIG, {
          idempotency_key: KEY,
          groups: [
            { label: "a", statement_indexes: [0] },
            { label: "b", statement_indexes: [1] },
          ],
        }),
      {
        idempotency_key: KEY,
        groups: [
          { label: "a", statement_indexes: [0] },
          { label: "b", statement_indexes: [1] },
        ],
      },
    ],
    [
      "resolveConflict",
      op.resolveConflictApiV1MigrationsConnectionIdMigrationIdResolvePost,
      (c: Client) =>
        resolveConflict(c, CONNECTION_ID, MIG, { strategy: "skip", comment: "Not needed" }),
      { strategy: "skip", comment: "Not needed" },
    ],
    [
      "explainConflicts",
      op.explainMigrationConflictsApiV1MigrationsConnectionIdMigrationIdExplainConflictsPost,
      (c: Client) => explainConflicts(c, CONNECTION_ID, MIG),
      {},
    ],
    [
      "requestApproval",
      op.createMigrationApprovalRequestApiV1MigrationsConnectionIdMigrationIdApprovalRequestsPost,
      (c: Client) =>
        requestApproval(c, CONNECTION_ID, MIG, { reason: "Drop table", idempotency_key: KEY }),
      { reason: "Drop table", idempotency_key: KEY },
    ],
    [
      "reviewApproval",
      op.createMigrationApprovalReviewApiV1MigrationsConnectionIdMigrationIdApprovalReviewsPost,
      (c: Client) =>
        reviewApproval(c, CONNECTION_ID, MIG, {
          decision: "rejected",
          comment: "No",
          idempotency_key: KEY,
        }),
      { decision: "rejected", comment: "No", idempotency_key: KEY },
    ],
    [
      "cancelApproval",
      op.cancelMigrationApprovalRequestApiV1MigrationsConnectionIdMigrationIdApprovalCancelPost,
      (c: Client) =>
        cancelApproval(c, CONNECTION_ID, MIG, { reason: "Not needed", idempotency_key: KEY }),
      { reason: "Not needed", idempotency_key: KEY },
    ],
    [
      "addApprovalComment",
      op.createMigrationApprovalCommentApiV1MigrationsConnectionIdMigrationIdApprovalCommentsPost,
      (c: Client) =>
        addApprovalComment(c, CONNECTION_ID, MIG, { comment: "Looks fine", idempotency_key: KEY }),
      { comment: "Looks fine", idempotency_key: KEY },
    ],
    [
      "createApplyWindow",
      op.createMigrationApplyWindowApiV1MigrationsConnectionIdApplyWindowsPost,
      (c: Client) =>
        createApplyWindow(c, CONNECTION_ID, {
          name: "Nights",
          days_of_week: [0, 1],
          start_time: "22:00",
          end_time: "02:00",
          timezone: "Europe/Berlin",
          idempotency_key: KEY,
        }),
      {
        name: "Nights",
        days_of_week: [0, 1],
        start_time: "22:00",
        end_time: "02:00",
        timezone: "Europe/Berlin",
        idempotency_key: KEY,
      },
    ],
    [
      "updateApplyWindow",
      op.updateMigrationApplyWindowApiV1MigrationsConnectionIdApplyWindowsWindowIdPatch,
      (c: Client) =>
        updateApplyWindow(c, CONNECTION_ID, "w1", { is_active: false, idempotency_key: KEY }),
      { is_active: false, idempotency_key: KEY },
    ],
    [
      "deleteApplyWindow",
      op.deleteMigrationApplyWindowApiV1MigrationsConnectionIdApplyWindowsWindowIdDelete,
      (c: Client) => deleteApplyWindow(c, CONNECTION_ID, "w1", KEY),
      { confirm_delete: true, idempotency_key: KEY },
    ],
    [
      "putGovernancePolicy",
      op.putMigrationGovernancePolicyApiV1MigrationsConnectionIdGovernancePolicyPut,
      (c: Client) =>
        putGovernancePolicy(c, CONNECTION_ID, {
          expected_version: 3,
          self_approval_allowed: true,
          idempotency_key: KEY,
        }),
      { expected_version: 3, self_approval_allowed: true, idempotency_key: KEY },
    ],
    [
      "adoptDrift",
      op.adoptLiveDriftApiV1MigrationsConnectionIdDriftAdoptPost,
      (c: Client) => adoptDrift(c, CONNECTION_ID, { label: "Hotfix" }),
      { label: "Hotfix" },
    ],
    [
      "updateEventRetention",
      op.updateMigrationEventRetentionApiV1MigrationsConnectionIdEventsEventIdRetentionPatch,
      (c: Client) =>
        updateEventRetention(c, CONNECTION_ID, "e1", {
          reason: "Audit",
          retention_hold: true,
          idempotency_key: KEY,
        }),
      { reason: "Audit", retention_hold: true, idempotency_key: KEY },
    ],
    [
      "updateForceAuditRetention",
      op.updateForceAuditRetentionApiV1MigrationsConnectionIdForceAuditsAuditIdRetentionPatch,
      (c: Client) =>
        updateForceAuditRetention(c, CONNECTION_ID, "f1", {
          reason: "Audit",
          retained_until: "2027-01-01T00:00:00Z",
          idempotency_key: KEY,
        }),
      { reason: "Audit", retained_until: "2027-01-01T00:00:00Z", idempotency_key: KEY },
    ],
    [
      "retryDelivery",
      op.retryMigrationNotificationApiV1MigrationsConnectionIdNotificationsNotificationIdRetryPost,
      (c: Client) =>
        retryDelivery(c, CONNECTION_ID, "n1", {
          next_attempt_at: "2026-12-08T10:00:00Z",
          idempotency_key: KEY,
        }),
      { next_attempt_at: "2026-12-08T10:00:00Z", idempotency_key: KEY },
    ],
    [
      "cancelDelivery",
      op.cancelMigrationNotificationApiV1MigrationsConnectionIdNotificationsNotificationIdCancelPost,
      (c: Client) =>
        cancelDelivery(c, CONNECTION_ID, "n1", { reason: "Stale", idempotency_key: KEY }),
      { reason: "Stale", idempotency_key: KEY },
    ],
    [
      "deadLetterDelivery",
      op.deadLetterMigrationNotificationApiV1MigrationsConnectionIdNotificationsNotificationIdDeadLetterPost,
      (c: Client) =>
        deadLetterDelivery(c, CONNECTION_ID, "n1", { reason: "Bounced", idempotency_key: KEY }),
      { reason: "Bounced", idempotency_key: KEY },
    ],
  ] as const)("%s sends its generated body", async (_name, operation, call, body) => {
    const seen = capture(operation, {} as never);
    await call(client);
    expect(seen.body).toEqual(body);
  });

  it("suggestRenameResolution and deleteMigration reach their routes", async () => {
    const rename = capture(
      op.suggestRenameResolutionApiV1MigrationsConnectionIdMigrationIdSuggestRenameResolutionPost,
      { suggestions: [] } as never
    );
    await suggestRenameResolution(client, CONNECTION_ID, MIG);
    expect(rename.params.migration_id).toBe(MIG);
    const removed = capture(op.deleteMigrationApiV1MigrationsConnectionIdMigrationIdDelete, null);
    await deleteMigration(client, CONNECTION_ID, MIG);
    expect(removed.params.migration_id).toBe(MIG);
  });
});

describe("apply, rollback and rewind (task 6)", () => {
  const queued = {
    status: "applying" as const,
    task_id: "t1",
    migration_id: MIG,
    message: "Queued",
  };

  it("applyMigration sends async_apply in the body, never in the query, and keeps a 202", async () => {
    let seen: Seen = { body: undefined, query: "", params: {} };
    server.use(
      handle(
        op.applyMigrationApiV1MigrationsConnectionIdMigrationIdApplyPost,
        async ({ request }) => {
          seen = { body: await request.json(), query: new URL(request.url).search, params: {} };
          return HttpResponse.json(queued, { status: 202 }) as Response;
        }
      )
    );
    const answer = await applyMigration(client, CONNECTION_ID, MIG, { idempotencyKey: KEY });
    expect(answer).toEqual({ ok: true, status: 202, data: queued });
    expect(seen.query).toBe("");
    expect(seen.body).toEqual({ async_apply: true, idempotency_key: KEY });
  });

  it("applyAll sends async_apply in the body and one token for the set", async () => {
    const seen = capture(op.applyAllPendingApiV1MigrationsConnectionIdApplyAllPost, []);
    await applyAll(client, CONNECTION_ID, { idempotencyKey: KEY, confirmToken: "tok" });
    expect(seen.query).toBe("");
    expect(seen.body).toEqual({
      async_apply: true,
      idempotency_key: KEY,
      confirmed: true,
      confirm_token: "tok",
    });
  });

  it("never sends confirmed without a token, and sends one backup choice", async () => {
    const seen = capture(
      op.applyMigrationApiV1MigrationsConnectionIdMigrationIdApplyPost,
      migrationRow(206)
    );
    await applyMigration(client, CONNECTION_ID, MIG, {
      idempotencyKey: KEY,
      confirmToken: "",
      backup: { id: "b1" },
    });
    expect(seen.body).toEqual({ async_apply: true, idempotency_key: KEY, backup_id: "b1" });
  });

  it("returns a refusal unthrown with its code and body", async () => {
    capture(
      op.applyMigrationApiV1MigrationsConnectionIdMigrationIdApplyPost,
      problem(409, { code: "CONFIRMATION_REQUIRED" })
    );
    const answer = await applyMigration(client, CONNECTION_ID, MIG, { idempotencyKey: KEY });
    expect(answer.ok).toBe(false);
    if (!answer.ok) {
      expect(answer.status).toBe(409);
      expect(answer.error.code).toBe("CONFIRMATION_REQUIRED");
    }
  });

  it("sends no async flag on rollback, rollback-to or rewind apply, and trims the reason", async () => {
    const rollback = capture(
      op.rollbackMigrationApiV1MigrationsConnectionIdMigrationIdRollbackPost,
      migrationRow(206)
    );
    await rollbackMigration(client, CONNECTION_ID, MIG, {
      idempotencyKey: KEY,
      reason: "  Broke checkout  ",
      backup: { auto: true },
    });
    expect(rollback.body).toEqual({ idempotency_key: KEY, reason: "Broke checkout" });

    const to = capture(
      op.rollbackToMigrationApiV1MigrationsConnectionIdRollbackToTargetMigrationIdPost,
      []
    );
    await rollbackTo(client, CONNECTION_ID, MIG, {
      idempotencyKey: KEY,
      reason: "Back to 205 now",
    });
    expect(to.body).toEqual({ idempotency_key: KEY, reason: "Back to 205 now" });
    expect(to.params.target_migration_id).toBe(MIG);

    const rewind = capture(
      op.applyCompensatingRewindApiV1MigrationsConnectionIdRewindApplyPost,
      migrationRow(206)
    );
    await applyRewind(client, CONNECTION_ID, MIG, {
      idempotencyKey: KEY,
      reason: "Undo the drop",
      backup: { auto: true },
    });
    expect(rewind.body).toEqual({
      idempotency_key: KEY,
      reason: "Undo the drop",
      auto_backup: true,
      target_migration_id: MIG,
    });
  });

  it("simulates rollback-to with no body and plans a rewind with its target", async () => {
    const simulate = capture(
      op.simulateRollbackToApiV1MigrationsConnectionIdRollbackToTargetMigrationIdSimulatePost,
      {} as never
    );
    await simulateRollbackTo(client, CONNECTION_ID, MIG);
    expect(simulate.body).toBeUndefined();
    const plan = capture(
      op.planCompensatingRewindApiV1MigrationsConnectionIdRewindPlanPost,
      {} as never
    );
    await planRewind(client, CONNECTION_ID, MIG);
    expect(plan.body).toEqual({ target_migration_id: MIG });
    const sim = capture(
      op.simulateRewindPlanApiV1MigrationsConnectionIdRewindPlanSimulatePost,
      {} as never
    );
    await simulateRewind(client, CONNECTION_ID, MIG);
    expect(sim.body).toEqual({ target_migration_id: MIG });
  });
});

describe("history diff and backups (tasks 7 and 8)", () => {
  it("historyDiff sends the two versions and the semantic flag, and keeps Retry-After", async () => {
    const seen = capture(
      op.migrationHistoryDiffApiV1SchemaConnectionIdHistoryDiffPost,
      {} as never
    );
    await historyDiff(client, CONNECTION_ID, {
      from_version: "a",
      to_version: "b",
      semantic: true,
    });
    expect(seen.body).toEqual({ from_version: "a", to_version: "b", semantic: true });

    capture(
      op.migrationHistoryDiffApiV1SchemaConnectionIdHistoryDiffPost,
      problem(429, { code: "RATE_LIMITED" }, { retryAfter: 12 })
    );
    await expect(
      historyDiff(client, CONNECTION_ID, { from_version: "a", to_version: "b", semantic: false })
    ).rejects.toMatchObject({ status: 429, retryAfter: 12 });
  });

  it("listCompletedBackups keeps completed backups in the server's order", async () => {
    const base = {
      created_at: "2026-12-01T00:00:00Z",
      format: "calyph" as const,
      label: "b",
      part_count: 1,
      privilege_warnings: [],
      schema_order_index: 0,
    };
    capture(op.listBackupsApiV1BackupsConnectionIdGet, {
      backups: [
        { ...base, id: "b3", status: "completed" as const },
        { ...base, id: "b2", status: "failed" as const },
        { ...base, id: "b1", status: "completed" as const },
      ],
      limit: 50,
      offset: 0,
      total: 3,
    });
    const backups = await listCompletedBackups(client, CONNECTION_ID);
    expect(backups.map((b) => b.id)).toEqual(["b3", "b1"]);
  });
});
