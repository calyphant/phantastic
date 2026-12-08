import { beforeEach, describe, expect, it } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import type { ApprovalRequestResponse } from "#lib/api/index.ts";
import {
  approvalComment,
  approvalRequest,
  approvalStatusOf,
  migrationId,
} from "#lib/testing/api/fixtures/migrations.ts";
import { CONNECTION_ID } from "#lib/testing/api/fixtures/tables.ts";
import { people, rosterFor, workspaces } from "#lib/testing/api/fixtures/teams.ts";
import { signedInUser } from "#lib/testing/api/fixtures/users.ts";
import { handle, op, sessionFresh } from "#lib/testing/api/handlers.ts";
import { worker } from "#lib/testing/api/worker.ts";
import { expectNoAxeViolations } from "#lib/testing/axe.ts";
import Fixture from "./approval-tab.fixture.svelte";

// Phase 6 tasks 43 to 46 (D19): each status is worded with its next step; Approve is hidden from
// the requester unless the policy allows self-approval; Reject needs a comment; a request sends
// its reason and reviewers with an idempotency key; the server's refusal codes are worded.

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const refusal = (status: number, code: string) =>
  json(status, { code, error: code, detail: { code, message: code } });

let request: ApprovalRequestResponse | null;
let reviewAnswer: (body: Record<string, unknown>) => Response;
const sent: Record<string, unknown>[] = [];

beforeEach(() => {
  request = approvalRequest();
  sent.length = 0;
  reviewAnswer = () => json(200, approvalStatusOf(request!));
  worker.use(
    sessionFresh(),
    handle(
      op.getMigrationApprovalStatusApiV1MigrationsConnectionIdMigrationIdApprovalStatusGet,
      () =>
        request
          ? approvalStatusOf(request)
          : {
              migration_id: migrationId(206),
              approval_required: true,
              status: "missing" as const,
              approval_request_id: null,
              required_approvals: 2,
              received_approvals: 0,
              reviewers: [],
            }
    ),
    handle(op.listMigrationApprovalRequestsApiV1MigrationsConnectionIdApprovalRequestsGet, () => ({
      items: request ? [request] : [],
      total: request ? 1 : 0,
      limit: 1,
      offset: 0,
    })),
    handle(
      op.listMigrationApprovalCommentsApiV1MigrationsConnectionIdMigrationIdApprovalCommentsGet,
      () => ({ items: [approvalComment()], total: 1, limit: 20, offset: 0 })
    ),
    handle(op.listWorkspaceMembersApiV1TeamsWorkspacesWorkspaceIdMembersGet, () => ({
      members: rosterFor("owner"),
    })),
    handle(
      op.createMigrationApprovalReviewApiV1MigrationsConnectionIdMigrationIdApprovalReviewsPost,
      async ({ request: http }) => {
        const body = (await http.json()) as Record<string, unknown>;
        sent.push(body);
        return reviewAnswer(body);
      }
    ),
    handle(
      op.createMigrationApprovalRequestApiV1MigrationsConnectionIdMigrationIdApprovalRequestsPost,
      async ({ request: http }) => {
        const body = (await http.json()) as Record<string, unknown>;
        sent.push(body);
        request = approvalRequest({
          reason: String(body.reason),
          received_approvals: 0,
          reviewers: [],
        });
        return json(201, request);
      }
    )
  );
});

const show = (
  overrides: Partial<{ userId: string; editor: boolean; admin: boolean; self: boolean }> = {}
) =>
  render(Fixture, {
    workspaceId: workspaces.owner.id,
    connectionId: CONNECTION_ID,
    migrationId: migrationId(206),
    userId: overrides.userId ?? signedInUser.id,
    editor: overrides.editor ?? true,
    admin: overrides.admin ?? true,
    selfApprovalAllowed: overrides.self ?? false,
  });

describe("approval tab", () => {
  it("shows a pending request with its progress, reviews and thread", async () => {
    const screen = await show();
    await expect
      .element(page.getByTestId("approval-status"))
      .toHaveTextContent("Waiting for reviewers");
    await expect
      .element(page.getByTestId("approval-progress"))
      .toHaveTextContent("1 of 2 approvals");
    await expect.element(page.getByTestId("approval-reviewer")).toHaveTextContent(people.bea.name);
    await expect.element(page.getByTestId("approval-comment")).toHaveTextContent(people.cleo.name);
    await expect.element(page.getByTestId("approval-approve")).toBeVisible();
    await expectNoAxeViolations(screen.container);
  });

  it("hides Approve from the requester unless self-approval is allowed", async () => {
    await show({ userId: people.cleo.id });
    await expect.element(page.getByTestId("approval-self-hidden")).toBeVisible();
    await expect.element(page.getByTestId("approval-approve")).not.toBeInTheDocument();
  });

  it("shows Approve to the requester when the policy allows it", async () => {
    await show({ userId: people.cleo.id, self: true });
    await expect.element(page.getByTestId("approval-approve")).toBeVisible();
  });

  it("offers no review to a non-admin, and no cancel to someone else's editor", async () => {
    await show({ admin: false });
    await expect.element(page.getByTestId("approval-status")).toBeVisible();
    await expect.element(page.getByTestId("approval-review")).not.toBeInTheDocument();
    await expect.element(page.getByTestId("approval-cancel-open")).not.toBeInTheDocument();
  });

  it("needs a comment to reject and sends it with the decision", async () => {
    await show();
    const reject = page.getByTestId("approval-reject");
    await expect.element(reject).toBeDisabled();
    await page.getByLabelText("Review comment").fill("Keep the table until the export runs.");
    await reject.click();
    await expect.poll(() => sent.length).toBe(1);
    expect(sent[0]).toEqual({
      decision: "rejected",
      comment: "Keep the table until the export runs.",
      idempotency_key: expect.any(String),
    });
  });

  it("words the server's refusal codes", async () => {
    reviewAnswer = () => refusal(409, "DUPLICATE_REVIEWER_DECISION");
    await show();
    await page.getByTestId("approval-approve").click();
    await expect
      .element(page.getByTestId("approval-refused"))
      .toHaveTextContent("You already reviewed this request.");
  });

  it("requests approval with a reason and chosen reviewers", async () => {
    request = null;
    const screen = await show();
    await expect.element(page.getByTestId("approval-status")).toHaveTextContent("Approval needed");
    await page.getByTestId("approval-request-open").click();
    const send = page.getByTestId("approval-request-send");
    await expect.element(send).toBeDisabled();
    await page.getByLabelText("Why it needs review").fill("Drops a retired table.");
    await page.getByLabelText(people.bea.name).click();
    await expectNoAxeViolations(screen.container);
    await send.click();
    await expect.poll(() => sent.length).toBe(1);
    expect(sent[0]).toEqual({
      reason: "Drops a retired table.",
      requested_reviewer_ids: [people.bea.id],
      idempotency_key: expect.any(String),
    });
    await expect
      .element(page.getByTestId("approval-status"))
      .toHaveTextContent("Waiting for reviewers");
  });
});
