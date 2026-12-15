import { http, HttpResponse, type HttpHandler } from "msw";
import type { MigrationEnvironmentResponse, PromotionRunResponse } from "#lib/api/index.ts";
import { readOnlyConnection, readWriteConnection } from "#lib/testing/api/fixtures/connections.ts";
import {
  driftFinding,
  promotionDriftReport,
  seriesTree,
} from "#lib/testing/api/fixtures/migrations.ts";
import { handle, op, type ResolverInfo } from "#lib/testing/api/handlers.ts";
import { emit } from "./socket-hub.ts";
import { workspacesOf } from "./state.ts";

// Environments and promotion runs (Phase 6 tasks 64 to 70, D27, D28): the workspace's
// environments in the order returned, and the promotion runs a branch promotes into. Tests run
// in one worker against one mock process, so each spec resets it first (`POST /__mock/reset`)
// and no test sees another's writes.

interface Helpers {
  claimsOf(request: { headers: Headers }): { sub?: string; workspace_id?: string | null } | null;
  unauthorized(): Response;
}

const coded = (status: number, code: string, message = code) =>
  HttpResponse.json(
    { code, error: message, detail: { code, message }, request_id: "mock" } as never,
    { status }
  );

const now = () => new Date().toISOString();

const seedEnvironments = (): MigrationEnvironmentResponse[] => [
  {
    id: "e1000000-0000-4000-8000-000000000001",
    workspace_id: "",
    connection_id: readWriteConnection.id,
    name: "Staging",
    kind: "staging",
    promotion_order: 1,
    requires_approval: true,
    requires_backup: false,
    created_by: null,
    created_at: "2026-06-28T12:00:00+00:00",
    updated_at: "2026-06-28T12:00:00+00:00",
  },
  {
    id: "e1000000-0000-4000-8000-000000000002",
    workspace_id: "",
    connection_id: readOnlyConnection.id,
    name: "Production",
    kind: "production",
    promotion_order: 2,
    requires_approval: true,
    requires_backup: true,
    created_by: null,
    created_at: "2026-06-28T12:00:00+00:00",
    updated_at: "2026-06-28T12:00:00+00:00",
  },
];

let environments: MigrationEnvironmentResponse[] = seedEnvironments();

/** The promotion runs, as created (Phase 6 tasks 66 to 70, D27). */
let runs: PromotionRunResponse[] = [];
/** The next apply answers `409 PROMOTION_DRIFT_STALE` once, then clears (task 69). */
let staleNextApply = false;
/** What the stale refusal means for the run (2026-12-13, backend question 91). */
let staleOutcome: "blocked" | "warning" | "requires_review" = "blocked";
/** The next drift check answers a hard block instead of ready (task 68). */
let driftOutcome: "ready" | "blocked" = "ready";
/** The apply job's timer, cleared on reset so a finished test cannot apply into the next. */
let running: ReturnType<typeof setTimeout> | null = null;

export function resetPromotion(): void {
  environments = seedEnvironments();
  runs = [];
  staleNextApply = false;
  staleOutcome = "blocked";
  driftOutcome = "ready";
  if (running) clearTimeout(running);
  running = null;
}

const RANK = { viewer: 0, editor: 1, admin: 2, owner: 3 } as const;

export function promotionHandlers(h: Helpers): HttpHandler[] {
  /** The caller's workspace and role there, or the refusal. */
  function memberOf(info: ResolverInfo, min: keyof typeof RANK): string | Response {
    const claims = h.claimsOf(info.request);
    if (!claims?.sub || !claims.workspace_id) return h.unauthorized();
    const found = workspacesOf(claims.sub).find((w) => w.id === claims.workspace_id);
    const role = found?.role;
    if (role === undefined || RANK[role] < RANK[min]) {
      return coded(403, "INSUFFICIENT_ROLE", `Requires ${min} role.`);
    }
    return claims.workspace_id;
  }

  return [
    // The environments list (Phase 6 task 64, D28): in the order returned, never re-sorted.
    handle(op.listPromotionEnvironmentsApiV1MigrationsEnvironmentsGet, (info) => {
      const workspaceId = memberOf(info, "viewer");
      if (typeof workspaceId !== "string") return workspaceId;
      const items = environments.map((item) => ({ ...item, workspace_id: workspaceId }));
      return { items, total: items.length };
    }),
    // Create (Phase 6 task 64): a duplicate name is refused; the connection must exist.
    handle(op.createPromotionEnvironmentApiV1MigrationsEnvironmentsPost, async (info) => {
      const workspaceId = memberOf(info, "admin");
      if (typeof workspaceId !== "string") return workspaceId;
      const body = (await info.request.json()) as {
        connection_id: string;
        name: string;
        kind?: MigrationEnvironmentResponse["kind"];
        promotion_order?: number;
        requires_approval?: boolean;
        requires_backup?: boolean;
      };
      const name = body.name.trim();
      if (name.length < 1 || name.length > 80) {
        return coded(422, "INVALID_MIGRATION_SERIES_REQUEST", "Name must be 1 to 80 characters.");
      }
      if (environments.some((item) => item.name === name)) {
        return coded(
          409,
          "PROMOTION_ENVIRONMENT_CONFLICT",
          "Promotion environment name already exists."
        );
      }
      const created: MigrationEnvironmentResponse = {
        id: crypto.randomUUID(),
        workspace_id: workspaceId,
        connection_id: body.connection_id,
        name,
        kind: body.kind ?? "custom",
        promotion_order: body.promotion_order ?? 0,
        requires_approval: body.requires_approval ?? true,
        requires_backup: body.requires_backup ?? false,
        created_by: h.claimsOf(info.request)?.sub ?? null,
        created_at: now(),
        updated_at: now(),
      };
      environments.push(created);
      return HttpResponse.json(structuredClone(created) as never, { status: 201 });
    }),
    // Update (Phase 6 task 64): only the fields sent change; a duplicate name is refused.
    handle(
      op.updatePromotionEnvironmentApiV1MigrationsEnvironmentsEnvironmentIdPatch,
      async (info) => {
        const workspaceId = memberOf(info, "admin");
        if (typeof workspaceId !== "string") return workspaceId;
        const target = environments.find((item) => item.id === info.params.environment_id);
        if (!target) return coded(404, "PROMOTION_ENVIRONMENT_NOT_FOUND");
        const body = (await info.request.json()) as Record<string, unknown>;
        const name = typeof body.name === "string" ? body.name.trim() : undefined;
        if (
          name !== undefined &&
          environments.some((item) => item.id !== target.id && item.name === name)
        ) {
          return coded(
            409,
            "PROMOTION_ENVIRONMENT_CONFLICT",
            "Promotion environment update conflicts with an existing environment."
          );
        }
        for (const [key, value] of Object.entries(body)) {
          if (key === "name" && name !== undefined) target.name = name;
          else if (value !== undefined) {
            (target as Record<string, unknown>)[key] = value;
          }
        }
        target.updated_at = now();
        target.workspace_id = workspaceId;
        return structuredClone(target);
      }
    ),
    // Delete (Phase 6 task 64, D28): immediate and hard; runs keep the id for audit only.
    handle(op.deletePromotionEnvironmentApiV1MigrationsEnvironmentsEnvironmentIdDelete, (info) => {
      const workspaceId = memberOf(info, "admin");
      if (typeof workspaceId !== "string") return workspaceId;
      if (!environments.some((item) => item.id === info.params.environment_id)) {
        return coded(404, "PROMOTION_ENVIRONMENT_NOT_FOUND");
      }
      environments = environments.filter((item) => item.id !== info.params.environment_id);
      return undefined as never;
    }),
    // The run read (Phase 6 task 67, D27): the wizard's step comes from here, so the run is the
    // state; a run from another workspace is not visible to this caller.
    handle(op.getPromotionRunApiV1MigrationsPromotionRunsPromotionRunIdGet, (info) => {
      const workspaceId = memberOf(info, "viewer");
      if (typeof workspaceId !== "string") return workspaceId;
      const run = runs.find((item) => item.id === info.params.promotion_run_id);
      if (!run || run.workspace_id !== workspaceId) return coded(404, "PROMOTION_RUN_NOT_FOUND");
      return structuredClone(run);
    }),
    // Create (Phase 6 task 66, D27): one item per migration sent, or per series migration for
    // the whole branch; the run starts a draft on the drift step.
    handle(
      op.createPromotionRunApiV1MigrationsSourceConnectionIdSeriesSeriesIdPromotionRunsPost,
      async (info) => {
        const workspaceId = memberOf(info, "admin");
        if (typeof workspaceId !== "string") return workspaceId;
        const body = (await info.request.json()) as {
          target_connection_id: string;
          target_environment_id?: string | null;
          source_schema: string;
          migration_ids?: string[];
        };
        const series = seriesTree.items.find((item) => item.id === info.params.series_id);
        const sourceIds = body.migration_ids ?? series?.migrations?.map((item) => item.id) ?? [];
        const created: PromotionRunResponse = {
          id: crypto.randomUUID(),
          workspace_id: workspaceId,
          source_connection_id: String(info.params.source_connection_id),
          source_series_id: String(info.params.series_id),
          target_connection_id: body.target_connection_id,
          target_environment_id: body.target_environment_id ?? null,
          status: "draft",
          bundle_checksum: "sha256:00000000",
          bundle_export_id: null,
          drift_report: null,
          items: sourceIds.map((id, index) => ({
            id: crypto.randomUUID(),
            order_index: index,
            source_migration_id: id,
            status: "pending",
            target_migration_id: null,
            created_at: now(),
          })),
          created_at: now(),
          updated_at: now(),
        };
        runs.push(created);
        return HttpResponse.json(structuredClone(created) as never, { status: 201 });
      }
    ),
    // Drift check (Phase 6 task 68, D27): one warning finding, epoch 7; the report is
    // re-stamped on every check, so a re-check after stale drift moves the wizard on.
    handle(
      op.checkPromotionDriftApiV1MigrationsPromotionRunsPromotionRunIdDriftCheckPost,
      async (info) => {
        const workspaceId = memberOf(info, "admin");
        if (typeof workspaceId !== "string") return workspaceId;
        const run = runs.find((item) => item.id === info.params.promotion_run_id);
        if (!run || run.workspace_id !== workspaceId) {
          return coded(404, "PROMOTION_RUN_NOT_FOUND");
        }
        await info.request.json();
        if (driftOutcome === "blocked") {
          driftOutcome = "ready";
          run.drift_report = {
            ...promotionDriftReport(),
            status: "hard_block",
            findings: [
              driftFinding({
                severity: "hard_block",
                hard_block_reason: "Table orders_extra exists only on the target.",
              }),
            ],
            introspection_timestamp: now(),
          };
          run.bundle_export_id = crypto.randomUUID();
          run.status = "blocked";
          run.updated_at = now();
          return structuredClone(run);
        }
        run.drift_report = {
          ...promotionDriftReport(),
          introspection_timestamp: now(),
        };
        run.bundle_export_id = crypto.randomUUID();
        run.status = "ready";
        run.updated_at = now();
        return structuredClone(run);
      }
    ),
    // Bundle (Phase 6 task 68): only the checksum and expiry the drift step shows.
    handle(op.getPromotionBundleApiV1MigrationsPromotionRunsPromotionRunIdBundleGet, (info) => {
      const workspaceId = memberOf(info, "viewer");
      if (typeof workspaceId !== "string") return workspaceId;
      const run = runs.find((item) => item.id === info.params.promotion_run_id);
      if (!run || run.workspace_id !== workspaceId || !run.bundle_export_id) {
        return coded(404, "PROMOTION_BUNDLE_NOT_FOUND");
      }
      return {
        bundle_checksum: run.bundle_checksum,
        expires_at: new Date(Date.now() + 3_600_000).toISOString(),
      } as never;
    }),
    // Import (Phase 6 task 68, D27): the run's environment is kept, or the one chosen for a run
    // without one; every item gains its target migration, and the wizard moves to Apply.
    handle(
      op.importPromotionRunApiV1MigrationsPromotionRunsPromotionRunIdImportPost,
      async (info) => {
        const workspaceId = memberOf(info, "admin");
        if (typeof workspaceId !== "string") return workspaceId;
        const run = runs.find((item) => item.id === info.params.promotion_run_id);
        if (!run || run.workspace_id !== workspaceId) {
          return coded(404, "PROMOTION_RUN_NOT_FOUND");
        }
        const body = (await info.request.json()) as {
          target_environment_id?: string | null;
          target_schema?: string;
        };
        if (
          run.target_environment_id &&
          body.target_environment_id !== undefined &&
          body.target_environment_id !== run.target_environment_id
        ) {
          return coded(
            409,
            "PROMOTION_ENVIRONMENT_CONFLICT",
            "The run keeps the environment it started with."
          );
        }
        if (
          body.target_environment_id &&
          !environments.some((item) => item.id === body.target_environment_id)
        ) {
          return coded(409, "PROMOTION_ENVIRONMENT_NOT_FOUND", "That environment was deleted.");
        }
        run.target_environment_id = body.target_environment_id ?? run.target_environment_id;
        for (const item of run.items ?? []) item.target_migration_id = crypto.randomUUID();
        run.updated_at = now();
        return structuredClone(run);
      }
    ),
    // Apply (Phase 6 task 69, D27, D11): a stale flag answers `PROMOTION_DRIFT_STALE` once; an
    // environment that requires approval issues one confirmation token for the run; otherwise the
    // run applies item by item, each by its `migration_promotion_item_applied` frame.
    handle(
      op.applyPromotionRunApiV1MigrationsPromotionRunsPromotionRunIdApplyPost,
      async (info) => {
        const workspaceId = memberOf(info, "admin");
        if (typeof workspaceId !== "string") return workspaceId;
        const run = runs.find((item) => item.id === info.params.promotion_run_id);
        if (!run || run.workspace_id !== workspaceId) {
          return coded(404, "PROMOTION_RUN_NOT_FOUND");
        }
        const body = (await info.request.json()) as Record<string, unknown>;
        if (staleNextApply) {
          staleNextApply = false;
          // The 409 is plain, but the run's own status is set first (2026-12-13, backend
          // question 91): blocked for stale, missing or hard-blocking drift — the wizard
          // returns to the drift check; ready for a warning or a report that needs review,
          // which take a force approval or a review approval instead of a re-check.
          if (staleOutcome === "blocked") {
            run.drift_report = {
              ...promotionDriftReport(),
              status: "hard_block",
              findings: [
                driftFinding({
                  severity: "hard_block",
                  hard_block_reason: "Table orders_extra exists only on the target.",
                }),
              ],
              introspection_timestamp: now(),
            };
            run.status = "blocked";
          } else if (staleOutcome === "warning") {
            run.drift_report = { ...promotionDriftReport(), introspection_timestamp: now() };
            run.status = "ready";
          } else {
            run.drift_report = {
              ...promotionDriftReport(),
              status: "requires_review",
              findings: [
                driftFinding({
                  severity: "requires_review",
                  review_reason: "A reviewer must approve this target-only change.",
                }),
              ],
              introspection_timestamp: now(),
            };
            run.status = "ready";
          }
          run.updated_at = now();
          return coded(
            409,
            "PROMOTION_DRIFT_STALE",
            "The target schema changed since the drift check. Run the drift check again."
          );
        }
        const environment = environments.find((item) => item.id === run.target_environment_id);
        if (environment?.requires_approval && !body.confirm_token) {
          return HttpResponse.json(
            {
              code: "PROMOTION_ENVIRONMENT_POLICY_CONFIRMATION_REQUIRED",
              error: "This promotion needs a confirmation.",
              detail: {
                status: "blocked",
                code: "PROMOTION_ENVIRONMENT_POLICY_CONFIRMATION_REQUIRED",
                message: "Confirm this promotion.",
                pending_predecessor_count: 0,
                sql: [],
                conflicts: [],
                next_actions: [],
                warnings: [
                  {
                    code: "CONFIRMATION_CHALLENGE",
                    message: "Confirm this promotion.",
                    confirm_token: "tok-promotion-e2e",
                    expires_in_seconds: 300,
                  },
                ],
              },
              request_id: "mock",
            } as never,
            { status: 409 }
          );
        }
        run.status = "applying";
        for (const item of run.items ?? []) item.status = "applying";
        run.updated_at = now();
        const snapshot = structuredClone(run);
        const queue = [...(run.items ?? [])];
        const step = () => {
          const item = queue.shift();
          if (!item) {
            run.status = "applied";
            run.updated_at = now();
            running = null;
            return;
          }
          item.status = "applied";
          emit(workspaceId, {
            event: "migration_promotion_item_applied",
            emitted_at: new Date().toISOString(),
            actor_id: null,
            connection_id: run.source_connection_id,
            data: {
              // The frame's checksum is the raw 64-hex digest (`zPromotionItemData`), not the
              // run's `sha256:`-prefixed field: the socket drops a frame that fails the schema.
              bundle_checksum: "0".repeat(64),
              item_id: item.id,
              promotion_run_id: run.id,
              target_migration_id: item.target_migration_id,
            },
            entity_id: item.id,
            event_id: crypto.randomUUID(),
            migration_id: null,
            type: "governance_event",
            workspace_id: workspaceId,
          });
          running = setTimeout(step, 200);
        };
        running = setTimeout(step, 400);
        return HttpResponse.json(snapshot as never, { status: 200 });
      }
    ),
    // Cancel (Phase 6 task 69, D27): until the run is terminal.
    handle(op.cancelPromotionRunApiV1MigrationsPromotionRunsPromotionRunIdCancelPost, (info) => {
      const workspaceId = memberOf(info, "admin");
      if (typeof workspaceId !== "string") return workspaceId;
      const run = runs.find((item) => item.id === info.params.promotion_run_id);
      if (!run || run.workspace_id !== workspaceId) {
        return coded(404, "PROMOTION_RUN_NOT_FOUND");
      }
      run.status = "cancelled";
      run.updated_at = now();
      return structuredClone(run);
    }),
    // Test control: the next apply answers `409 PROMOTION_DRIFT_STALE` once (task 69), with
    // the outcome the run carries: blocked, warning, or requires_review (2026-12-13).
    http.post("*/__mock/promotion/stale", async ({ request }) => {
      const { stale, outcome } = (await request.json()) as {
        stale: boolean;
        outcome?: "blocked" | "warning" | "requires_review";
      };
      staleNextApply = stale;
      if (outcome) staleOutcome = outcome;
      return new HttpResponse(null, { status: 204 });
    }),
    // Test control: the next drift check answers a hard block instead of ready (task 68).
    http.post("*/__mock/promotion/drift", async ({ request }) => {
      const { outcome } = (await request.json()) as { outcome: "ready" | "blocked" };
      driftOutcome = outcome;
      return new HttpResponse(null, { status: 204 });
    }),
  ];
}
