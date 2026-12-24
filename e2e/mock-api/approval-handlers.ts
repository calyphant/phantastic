import { HttpResponse, type HttpHandler } from "msw";
import type {
  ApprovalCommentResponse,
  ApprovalRequestResponse,
  ApprovalStatusResponse,
  MigrationResponse,
} from "#lib/api/index.ts";
import {
  approvalComment,
  approvalRequest,
  approvalStatusOf,
} from "#lib/testing/api/fixtures/migrations.ts";
import { handle, op, type ResolverInfo } from "#lib/testing/api/handlers.ts";

// Phase 6 tasks 42 to 46: the approval routes over one seeded request (row 206). Self-approval is
// off, as the fixture policy has it, so the requester's own Approve is refused as the server does.

let requests: ApprovalRequestResponse[] = [approvalRequest()];
let comments: ApprovalCommentResponse[] = [approvalComment()];
// Ids the mock makes start past the fixtures' own, so a new comment never repeats one.
let serial = 100;

export function resetApprovals(): void {
  requests = [approvalRequest()];
  comments = [approvalComment()];
}

const coded = (status: number, code: string, message = code) =>
  HttpResponse.json(
    { code, error: message, detail: { code, message }, request_id: "mock" } as never,
    { status }
  );

interface Context {
  connectionOf(info: ResolverInfo): string | Response;
  subOf(info: ResolverInfo): string | null;
  rowOf(id: string): MigrationResponse | undefined;
}

const latestOf = (migrationId: string) =>
  requests.filter((r) => r.migration_id === migrationId).at(-1);

const page = <T>(items: T[], url: URL) => {
  const limit = Number(url.searchParams.get("limit") ?? 50);
  const offset = Number(url.searchParams.get("offset") ?? 0);
  return { items: items.slice(offset, offset + limit), total: items.length, limit, offset };
};

export function approvalHandlers(ctx: Context): HttpHandler[] {
  function settle(request: ApprovalRequestResponse) {
    request.updated_at = new Date().toISOString();
    const row = ctx.rowOf(request.migration_id);
    if (row) row.approval_status = request.status;
  }

  return [
    handle(
      op.getMigrationApprovalStatusApiV1MigrationsConnectionIdMigrationIdApprovalStatusGet,
      (info) => {
        const connection = ctx.connectionOf(info);
        if (typeof connection !== "string") return connection;
        const id = String(info.params.migration_id);
        const latest = latestOf(id);
        if (latest) return approvalStatusOf(latest);
        const row = ctx.rowOf(id);
        if (!row) return coded(404, "MIGRATION_NOT_FOUND");
        const required = row.approval_status != null;
        return {
          migration_id: id,
          approval_required: required,
          status: (required ? "missing" : "not_required") as ApprovalStatusResponse["status"],
          approval_request_id: null,
          required_approvals: row.required_approvals ?? 0,
          received_approvals: 0,
          expires_at: null,
          rejection_reason: null,
          reviewers: [],
        };
      }
    ),
    handle(
      op.listMigrationApprovalRequestsApiV1MigrationsConnectionIdApprovalRequestsGet,
      (info) => {
        const connection = ctx.connectionOf(info);
        if (typeof connection !== "string") return connection;
        const url = new URL(info.request.url);
        const q = (name: string) => url.searchParams.get(name);
        let items = requests.filter(
          (r) =>
            (!q("status") || r.status === q("status")) &&
            (!q("risk_level") || r.risk_level === q("risk_level")) &&
            (!q("migration_id") || r.migration_id === q("migration_id")) &&
            (!q("expires_before") ||
              (r.expires_at !== null && r.expires_at < q("expires_before")!)) &&
            (!q("expires_after") || (r.expires_at !== null && r.expires_at > q("expires_after")!))
        );
        const by = (q("sort_by") ?? "created_at") as keyof ApprovalRequestResponse;
        const dir = q("sort_direction") === "asc" ? 1 : -1;
        items = [...items].sort(
          (a, b) => String(a[by] ?? "").localeCompare(String(b[by] ?? "")) * dir
        );
        return page(items, url);
      }
    ),
    handle(
      op.createMigrationApprovalRequestApiV1MigrationsConnectionIdMigrationIdApprovalRequestsPost,
      async (info) => {
        const connection = ctx.connectionOf(info);
        if (typeof connection !== "string") return connection;
        const row = ctx.rowOf(String(info.params.migration_id));
        if (!row) return coded(404, "MIGRATION_NOT_FOUND");
        if (latestOf(row.id)?.status === "pending") return coded(409, "APPROVAL_ALREADY_PENDING");
        const body = (await info.request.json()) as { reason: string; expires_at?: string };
        const now = new Date().toISOString();
        const created = approvalRequest({
          id: `a1000000-0000-4000-8000-${String(++serial).padStart(12, "0")}`,
          migration_id: row.id,
          risk_level: row.risk_level ?? "normal",
          reason: body.reason,
          required_approvals: row.required_approvals ?? 1,
          received_approvals: 0,
          created_by: ctx.subOf(info),
          expires_at: body.expires_at ?? null,
          created_at: now,
          updated_at: now,
          reviewers: [],
        });
        requests.push(created);
        settle(created);
        return HttpResponse.json(structuredClone(created) as never, { status: 201 });
      }
    ),
    handle(
      op.createMigrationApprovalReviewApiV1MigrationsConnectionIdMigrationIdApprovalReviewsPost,
      async (info) => {
        const connection = ctx.connectionOf(info);
        if (typeof connection !== "string") return connection;
        const latest = latestOf(String(info.params.migration_id));
        if (!latest) return coded(404, "APPROVAL_REQUEST_NOT_FOUND");
        if (latest.status !== "pending") return coded(409, "APPROVAL_ALREADY_RESOLVED");
        const sub = ctx.subOf(info);
        if (sub === latest.created_by) return coded(403, "SELF_APPROVAL_FORBIDDEN");
        const reviewers = latest.reviewers ?? [];
        if (reviewers.some((r) => r.reviewer_id === sub)) {
          return coded(409, "DUPLICATE_REVIEWER_DECISION");
        }
        const body = (await info.request.json()) as {
          decision: "approved" | "rejected";
          comment?: string;
        };
        reviewers.push({
          id: `a2000000-0000-4000-8000-${String(++serial).padStart(12, "0")}`,
          reviewer_id: sub,
          decision: body.decision,
          comment: body.comment ?? null,
          created_at: new Date().toISOString(),
        });
        latest.reviewers = reviewers;
        if (body.decision === "rejected") latest.status = "rejected";
        else if (++latest.received_approvals >= latest.required_approvals) {
          latest.status = "approved";
        }
        settle(latest);
        return approvalStatusOf(latest);
      }
    ),
    handle(
      op.cancelMigrationApprovalRequestApiV1MigrationsConnectionIdMigrationIdApprovalCancelPost,
      (info) => {
        const connection = ctx.connectionOf(info);
        if (typeof connection !== "string") return connection;
        const latest = latestOf(String(info.params.migration_id));
        if (!latest) return coded(404, "APPROVAL_REQUEST_NOT_FOUND");
        if (latest.status !== "pending") return coded(409, "APPROVAL_ALREADY_RESOLVED");
        latest.status = "cancelled";
        settle(latest);
        return approvalStatusOf(latest);
      }
    ),
    handle(
      op.listMigrationApprovalCommentsApiV1MigrationsConnectionIdMigrationIdApprovalCommentsGet,
      (info) => {
        const connection = ctx.connectionOf(info);
        if (typeof connection !== "string") return connection;
        const id = String(info.params.migration_id);
        const items = comments
          .filter((c) => c.migration_id === id)
          .sort((a, b) => b.created_at.localeCompare(a.created_at));
        return page(items, new URL(info.request.url));
      }
    ),
    handle(
      op.createMigrationApprovalCommentApiV1MigrationsConnectionIdMigrationIdApprovalCommentsPost,
      async (info) => {
        const connection = ctx.connectionOf(info);
        if (typeof connection !== "string") return connection;
        const latest = latestOf(String(info.params.migration_id));
        if (!latest) return coded(404, "APPROVAL_REQUEST_NOT_FOUND");
        const body = (await info.request.json()) as { comment: string };
        const created = approvalComment({
          id: `a3000000-0000-4000-8000-${String(++serial).padStart(12, "0")}`,
          approval_request_id: latest.id,
          migration_id: latest.migration_id,
          author_id: ctx.subOf(info),
          comment: body.comment,
          created_at: new Date().toISOString(),
        });
        comments.push(created);
        return HttpResponse.json(structuredClone(created) as never, { status: 201 });
      }
    ),
  ];
}
