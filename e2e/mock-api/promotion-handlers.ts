import { HttpResponse, type HttpHandler } from "msw";
import type { MigrationEnvironmentResponse } from "#lib/api/index.ts";
import { readOnlyConnection, readWriteConnection } from "#lib/testing/api/fixtures/connections.ts";
import { handle, op, type ResolverInfo } from "#lib/testing/api/handlers.ts";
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

export function resetPromotion(): void {
  environments = seedEnvironments();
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
  ];
}
