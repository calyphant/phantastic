import { describe, expect, it } from "vitest";
import { ApiError, type GateInput, type RawAnswer } from "#lib/api/index.ts";
import { migrationRow, promotionRun } from "#lib/testing/api/fixtures/migrations.ts";
import { ApplyFlow, type FlowStep } from "./apply-flow.svelte.ts";

// Phase 6 task 27 (D10 to D15): each documented answer leads to its step, every resend keeps the
// key and the gates given, a token goes once, and a double click sends one request.

const ok = (status: number, data: unknown): RawAnswer<unknown> => ({ ok: true, status, data });
const refused = (status: number, code: string, detail: unknown = null) =>
  ({
    ok: false,
    status,
    error: new ApiError({ status, code, detail, body: { code, error: code, detail } }),
  }) as RawAnswer<unknown>;
const blocked = (code: string, extra: Record<string, unknown> = {}) =>
  refused(409, code, {
    status: "blocked",
    code,
    message: `Blocked: ${code}`,
    pending_predecessor_count: 0,
    sql: [],
    conflicts: [],
    next_actions: [],
    warnings: [],
    ...extra,
  });
const challenge = (token: string) => ({
  code: "CONFIRMATION_CHALLENGE",
  message: "Confirm",
  confirm_token: token,
  expires_in_seconds: 60,
});

/** A flow over scripted answers, recording every gate set sent. */
function scripted(...answers: RawAnswer<unknown>[]) {
  const sent: GateInput[] = [];
  const settled: FlowStep[] = [];
  const flow = new ApplyFlow({
    send: async (gates) => {
      sent.push(gates);
      const next = answers.shift();
      if (!next) throw new Error("no scripted answer left");
      return next;
    },
    onSettled: (step) => settled.push(step),
  });
  return { flow, sent, settled };
}

const queued = ok(202, { status: "applying", task_id: "t1", migration_id: "m", message: "" });

describe("ApplyFlow", () => {
  it("queues on 202 and finishes on the applied or failed frame", async () => {
    const a = scripted(queued);
    await a.flow.start();
    expect(a.flow.step).toEqual({ kind: "queued", taskId: "t1", count: null });
    expect(a.settled).toHaveLength(1);
    a.flow.finish({ applied: true });
    expect(a.flow.step.kind).toBe("applied");

    const b = scripted(queued);
    await b.flow.start();
    b.flow.finish({ applied: false, message: "relation exists" });
    expect(b.flow.step).toEqual({ kind: "failed", message: "relation exists" });
  });

  it("confirms a 409 CONFIRMATION_REQUIRED token once, keeping the key", async () => {
    const { flow, sent } = scripted(
      blocked("CONFIRMATION_REQUIRED", { warnings: [challenge("tok-1")] }),
      ok(200, migrationRow(1, { execution_status: "applied" }))
    );
    await flow.start();
    expect(flow.step).toMatchObject({ kind: "confirm", challenge: { token: "tok-1" } });
    await flow.confirm("tok-1");
    expect(flow.step.kind).toBe("applied");
    expect(sent[0]?.confirmToken).toBeUndefined();
    expect(sent[1]).toMatchObject({
      confirmToken: "tok-1",
      idempotencyKey: sent[0]?.idempotencyKey,
    });
  });

  it("marks a challenge that answers a sent token as renewed: the set changed (D11)", async () => {
    const { flow, sent } = scripted(
      blocked("CONFIRMATION_REQUIRED", { warnings: [challenge("tok-1")] }),
      blocked("CONFIRMATION_REQUIRED", { warnings: [challenge("tok-2")] }),
      ok(202, { status: "applying", task_id: "t2", count: 3, message: "" })
    );
    await flow.start();
    expect(flow.step).toMatchObject({ kind: "confirm", renewed: false });
    await flow.confirm("tok-1");
    expect(flow.step).toMatchObject({
      kind: "confirm",
      renewed: true,
      challenge: { token: "tok-2" },
    });
    await flow.confirm("tok-2");
    expect(flow.step).toEqual({ kind: "queued", taskId: "t2", count: 3 });
    expect(new Set(sent.map((gates) => gates.idempotencyKey)).size).toBe(1);
  });

  it("confirms a registry challenge, then reads the row by id", async () => {
    const { flow, settled } = scripted(
      ok(200, {
        status: "review_required",
        sql: ["DROP TABLE x;"],
        affected_objects: [],
        migration_id: "m1",
        warnings: [challenge("tok-2")],
      }),
      ok(200, {
        status: "applied",
        sql: ["DROP TABLE x;"],
        affected_objects: [],
        migration_id: "m1",
      })
    );
    await flow.start();
    expect(flow.step.kind).toBe("confirm");
    await flow.confirm("tok-2");
    expect(flow.step).toEqual({ kind: "registered", migrationId: "m1" });
    expect(settled).toEqual([{ kind: "registered", migrationId: "m1" }]);
  });

  it("offers Try again, not Confirm, when no token came", async () => {
    const { flow, sent } = scripted(
      blocked("CONFIRMATION_REQUIRED"),
      blocked("CONFIRMATION_REQUIRED", { warnings: [challenge("tok-3")] })
    );
    await flow.start();
    expect(flow.step.kind).toBe("confirm_unavailable");
    // An expired token is handled the same way: a resend without one fetches a fresh challenge.
    await flow.tryAgain();
    expect(flow.step).toMatchObject({ kind: "confirm", challenge: { token: "tok-3" } });
    expect(sent.every((gates) => gates.confirmToken === undefined)).toBe(true);
  });

  it("sends auto_backup or a picked backup, never both, and asks again when too old", async () => {
    const { flow, sent } = scripted(blocked("BACKUP_REQUIRED"), blocked("BACKUP_TOO_OLD"), queued);
    await flow.start();
    expect(flow.step).toMatchObject({ kind: "backup", tooOld: false });
    await flow.useBackup({ id: "b-old" });
    expect(flow.step).toMatchObject({ kind: "backup", tooOld: true });
    await flow.useBackup({ auto: true });
    expect(flow.step.kind).toBe("queued");
    expect(sent.map((gates) => gates.backup)).toEqual([undefined, { id: "b-old" }, { auto: true }]);
  });

  it("names the window, the holder, the first pending and the conflicts", async () => {
    const { flow } = scripted(
      blocked("OUTSIDE_APPLY_WINDOW", { next_window: { next_start_at: "2026-12-08T21:00:00Z" } }),
      blocked("APPLY_LOCK_CONTENTION", {
        apply_lease_state: { applying: true, migration_version: "v9" },
        next_actions: [{ code: "wait_for_apply", label: "Wait" }],
      }),
      blocked("PENDING_PREDECESSORS", {
        pending_predecessor_count: 2,
        next_actions: [{ code: "apply_predecessors", label: "Apply earlier first" }],
      }),
      blocked("UNRESOLVED_CONFLICTS", {
        next_actions: [{ code: "resolve_conflicts", label: "Resolve" }],
      })
    );
    await flow.start();
    expect(flow.step).toMatchObject({
      kind: "blocked",
      answer: { nextWindowStartsAt: "2026-12-08T21:00:00Z" },
    });
    await flow.tryAgain();
    expect(flow.step).toMatchObject({
      kind: "blocked",
      answer: { lease: { migration_version: "v9" }, nextActions: [{ effect: "lease" }] },
    });
    await flow.tryAgain();
    expect(flow.step).toMatchObject({
      answer: { predecessors: 2, nextActions: [{ effect: "first_pending" }] },
    });
    await flow.tryAgain();
    expect(flow.step).toMatchObject({ answer: { nextActions: [{ effect: "conflicts" }] } });
  });

  it("refuses invalid SQL and a read-only connection in the server's words", async () => {
    const { flow } = scripted(
      refused(400, "INVALID_MIGRATION_SQL", { message: "syntax error at or near DROPP" }),
      refused(403, "READ_ONLY_CONNECTION", { hint: "Turn off read-only in settings" })
    );
    await flow.start();
    expect(flow.step).toMatchObject({
      kind: "refused",
      answer: {
        kind: "refused",
        code: "INVALID_MIGRATION_SQL",
        message: "syntax error at or near DROPP",
      },
    });
    await flow.tryAgain();
    expect(flow.step).toMatchObject({
      kind: "refused",
      answer: { kind: "access", hint: "Turn off read-only in settings" },
    });
  });

  it("asks again with a new key after a stale one, and drops the gates", async () => {
    const { flow, sent } = scripted(
      blocked("BACKUP_REQUIRED"),
      refused(409, "STALE_IDEMPOTENCY_KEY"),
      queued
    );
    await flow.start();
    await flow.useBackup({ auto: true });
    expect(flow.step.kind).toBe("stale_key");
    await flow.restart();
    expect(sent[2]?.idempotencyKey).not.toBe(sent[0]?.idempotencyKey);
    expect(sent[2]?.backup).toBeUndefined();
  });

  it("forces only with a trimmed reason, never on the first request", async () => {
    const { flow, sent } = scripted(blocked("APPROVAL_REQUIRED"), queued);
    await flow.start();
    await flow.force("   ");
    expect(sent).toHaveLength(1);
    await flow.force("  Hotfix for INC-42  ");
    expect(sent[0]?.forceReason).toBeUndefined();
    expect(sent[1]?.forceReason).toBe("Hotfix for INC-42");
  });

  it("sends one request for a double click", async () => {
    let release: (answer: RawAnswer<unknown>) => void = () => {};
    let calls = 0;
    const flow = new ApplyFlow({
      send: () => {
        calls += 1;
        return new Promise((resolve) => (release = resolve));
      },
    });
    const first = flow.start();
    const second = flow.start();
    release(queued);
    await Promise.all([first, second]);
    expect(calls).toBe(1);
    expect(flow.step.kind).toBe("queued");
  });

  it("settles a promotion apply on the run it answers (task 69, D27)", async () => {
    const run = promotionRun({ status: "applying" });
    const { flow, settled } = scripted(ok(200, run));
    await flow.start();
    expect(flow.step).toEqual({ kind: "promotion_run", run });
    expect(settled).toHaveLength(1);
  });

  it("returns to ready on dismiss from confirm without losing the key", async () => {
    const { flow, sent } = scripted(
      blocked("CONFIRMATION_REQUIRED", { warnings: [challenge("tok-1")] }),
      queued
    );
    await flow.start();
    expect(flow.step.kind).toBe("confirm");
    flow.dismiss();
    expect(flow.step).toEqual({ kind: "ready" });
    await flow.start();
    expect(flow.step).toEqual({ kind: "queued", taskId: "t1", count: null });
    expect(sent[1]?.idempotencyKey).toBe(sent[0]?.idempotencyKey);
  });
});
