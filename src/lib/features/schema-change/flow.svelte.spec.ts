import { describe, expect, it, vi } from "vitest";
import { createApiClient, type ApplyMode, type SqlPreviewResponse } from "#lib/api/index.ts";
import type { Access } from "#lib/domain/access/can.ts";
import { handle, op, problem } from "#lib/testing/api/handlers.ts";
import { worker } from "#lib/testing/api/worker.ts";
import { SchemaChangeFlow, type FlowOptions } from "./flow.svelte.ts";

// One case for each row of the Answer table in plan/rebuild/schema.md, against the real add
// column route through msw, plus the request rules: what a preview and a submit send, one flight
// at a time, cancellation on close, and no request when access refuses.

/** The add column body, as the operation takes it. */
type AddColumnBody = Parameters<typeof op.addColumnApiV1SchemaConnectionIdColumnsPost>[0]["body"];

const client = createApiClient({ baseUrl: "" });
const CONNECTION = "c0ffee00-0000-4000-8000-000000000001";
const ALLOWED: Access = { allowed: true };
const policy = { review_required_risk_levels: ["destructive"] };

const preview = (extra: Partial<SqlPreviewResponse> = {}): SqlPreviewResponse => ({
  dry_run: true,
  sql: ["ALTER TABLE public.users ADD COLUMN age integer"],
  risk_level: "normal",
  risk_reasons: ["adds a nullable column"],
  status: null,
  current_schema_epoch: 4,
  ...extra,
});

const submitted = (extra: Partial<SqlPreviewResponse> = {}) =>
  preview({ dry_run: false, ...extra });

type Reply = SqlPreviewResponse | Response;

/**
 * Answers the add column route: previews with `onPreview`, submits with the queued replies in
 * order. Every body is recorded.
 */
function route(submits: Reply[], onPreview: () => Reply = () => preview()) {
  const bodies: AddColumnBody[] = [];
  worker.use(
    handle(op.addColumnApiV1SchemaConnectionIdColumnsPost, async ({ request }) => {
      const body = (await request.json()) as AddColumnBody;
      bodies.push(body);
      if (body.dry_run) return onPreview();
      const next = submits.shift();
      if (!next) throw new Error("no submit reply queued");
      return next;
    })
  );
  return bodies;
}

function makeFlow(options: Partial<FlowOptions<AddColumnBody>> = {}) {
  const onSettled = vi.fn();
  const flow = new SchemaChangeFlow<AddColumnBody>({
    draft: () => ({ table_name: "users", column: { name: "age", data_type: "integer" } }),
    send: async (body, signal) =>
      (
        await op.addColumnApiV1SchemaConnectionIdColumnsPost({
          client,
          throwOnError: true,
          path: { connection_id: CONNECTION },
          body,
          signal,
        })
      ).data,
    epoch: () => 4,
    access: () => ALLOWED,
    applyAccess: () => ALLOWED,
    policy: () => policy,
    securityChange: false,
    onSettled,
    ...options,
  });
  return { flow, onSettled };
}

async function submit(flow: SchemaChangeFlow<AddColumnBody>, mode: ApplyMode = "now") {
  await flow.preview();
  expect(flow.state.status).toBe("previewed");
  await flow.submit(mode);
}

describe("SchemaChangeFlow: what it sends", () => {
  it("previews with dry_run and the epoch, then submits the same draft with the mode", async () => {
    const bodies = route([submitted({ status: "applied" })]);
    const { flow } = makeFlow();
    await submit(flow, "now");
    expect(bodies).toEqual([
      {
        table_name: "users",
        column: { name: "age", data_type: "integer" },
        dry_run: true,
        base_schema_epoch: 4,
      },
      {
        table_name: "users",
        column: { name: "age", data_type: "integer" },
        dry_run: false,
        apply_mode: "now",
        base_schema_epoch: 4,
      },
    ]);
  });

  it("never sends save_as_migration, even when the draft carries it", async () => {
    const bodies = route([submitted({ status: "applied" })]);
    const { flow } = makeFlow({
      draft: () =>
        ({
          table_name: "users",
          column: { name: "age", data_type: "integer" },
          save_as_migration: true,
        }) as AddColumnBody,
    });
    await submit(flow);
    for (const body of bodies) expect(body).not.toHaveProperty("save_as_migration");
  });

  it("offers only modes from the policy, and refuses a mode it did not offer", async () => {
    const bodies = route([], () => preview({ risk_level: "destructive" }));
    const { flow } = makeFlow();
    await flow.preview();
    expect(flow.offer?.modes).toEqual(["review_required", "pending"]);
    await flow.submit("now");
    expect(flow.state.status).toBe("previewed");
    expect(bodies).toHaveLength(1);
  });

  it("previews on a connection that cannot apply, and offers only save for later", async () => {
    const bodies = route([]);
    const apply: Access = {
      allowed: false,
      blocker: { code: "read_only_connection", label: "Read-only" },
      presentation: "disabled",
    };
    const { flow } = makeFlow({ applyAccess: () => apply });
    await flow.preview();
    expect(flow.offer?.modes).toEqual(["pending"]);
    expect(flow.offer?.applyBlocked?.code).toBe("read_only_connection");
    await flow.submit("now");
    expect(flow.state.status).toBe("previewed");
    expect(bodies).toHaveLength(1);
  });

  it("sends nothing when access refuses", async () => {
    const bodies = route([]);
    const access: Access = {
      allowed: false,
      blocker: { code: "read_only_connection", label: "Read-only" },
      presentation: "disabled",
    };
    const { flow } = makeFlow({ access: () => access });
    await flow.preview();
    expect(flow.state.status).toBe("draft");
    expect(bodies).toHaveLength(0);
  });

  it("keeps one flight: an edit drops the preview in flight and its answer", async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const bodies = route([], () => preview());
    worker.use(
      handle(op.addColumnApiV1SchemaConnectionIdColumnsPost, async ({ request }) => {
        bodies.push((await request.json()) as AddColumnBody);
        await gate;
        return preview();
      })
    );
    const { flow } = makeFlow();
    const flight = flow.preview();
    await vi.waitFor(() => expect(bodies).toHaveLength(1));
    flow.edit();
    expect(flow.state.status).toBe("draft");
    release();
    await flight;
    expect(flow.state.status).toBe("draft");
  });

  it("aborts the request in flight when the panel closes", async () => {
    let signal: AbortSignal | undefined;
    const { flow } = makeFlow({
      send: (_body, s) => {
        signal = s;
        return new Promise(() => {});
      },
    });
    void flow.preview();
    expect(flow.busy).toBe(true);
    flow.close();
    expect(signal?.aborted).toBe(true);
    expect(flow.state.status).toBe("draft");
  });
});

describe("SchemaChangeFlow: duplicate submits and closing mid-flight (task 98)", () => {
  it("sends one submit for a double click", async () => {
    const bodies = route([submitted({ status: "applied" })]);
    const { flow, onSettled } = makeFlow();
    await flow.preview();
    await Promise.all([flow.submit("now"), flow.submit("now")]);
    expect(bodies.filter((body) => !body.dry_run)).toHaveLength(1);
    expect(flow.state.status).toBe("applied");
    expect(onSettled).toHaveBeenCalledOnce();
  });

  it("spends a confirmation token once, however often confirm is pressed", async () => {
    const challenge = {
      code: "CONFIRMATION_CHALLENGE" as const,
      confirm_token: "cf_1",
      expires_in_seconds: 600,
    };
    const bodies = route([
      submitted({ requires_confirmation: true, warnings: [challenge] }),
      submitted({ status: "applied" }),
    ]);
    const { flow } = makeFlow();
    await submit(flow, "now");
    const token = flow.challenge!.token;
    await Promise.all([flow.confirm(token), flow.confirm(token)]);
    expect(bodies.filter((body) => body.confirmed)).toHaveLength(1);
    expect(flow.state.status).toBe("applied");
  });

  it("aborts a submit when the panel closes during it, and settles nothing", async () => {
    let signal: AbortSignal | undefined;
    let release!: (answer: SqlPreviewResponse) => void;
    const { flow, onSettled } = makeFlow({
      send: (body, s) => {
        if (body.dry_run) return Promise.resolve(preview());
        signal = s;
        return new Promise((resolve) => (release = resolve));
      },
    });
    await flow.preview();
    const flight = flow.submit("now");
    expect(flow.busy).toBe(true);
    flow.close();
    expect(signal?.aborted).toBe(true);
    // An answer that lands after the close changes nothing.
    release(submitted({ status: "applied" }));
    await flight;
    expect(flow.state.status).toBe("draft");
    expect(onSettled).not.toHaveBeenCalled();
  });
});

describe("SchemaChangeFlow: the Answer table", () => {
  it('status "applied": settles as applied', async () => {
    route([submitted({ status: "applied", message: "Execution successful." })]);
    const { flow, onSettled } = makeFlow();
    await submit(flow);
    expect(flow.state.status).toBe("applied");
    expect(onSettled).toHaveBeenCalledWith(expect.objectContaining({ status: "applied" }));
  });

  it("migration_id with a registered status: settles as pending with the migration", async () => {
    route([
      submitted({ status: "needs-review", migration_id: "mig_7", migration_label: "add age" }),
    ]);
    const { flow, onSettled } = makeFlow();
    await submit(flow, "pending");
    expect(flow.state).toMatchObject({ status: "pending", migrationId: "mig_7" });
    expect(onSettled).toHaveBeenCalledOnce();
  });

  it("requires_confirmation: holds the challenge, then resends the same body confirmed", async () => {
    const challenge = {
      code: "CONFIRMATION_CHALLENGE" as const,
      confirm_token: "cf_9",
      expires_in_seconds: 600,
    };
    const bodies = route([
      submitted({
        status: "blocked",
        code: "CONFIRMATION_REQUIRED",
        requires_confirmation: true,
        warnings: [challenge],
        risk_level: "risky",
      }),
      submitted({ status: "applied" }),
    ]);
    const { flow } = makeFlow();
    await submit(flow, "now");
    expect(flow.state.status).toBe("needs_confirmation");
    expect(flow.challenge).toMatchObject({
      token: "cf_9",
      expiresInSeconds: 600,
      riskLevel: "risky",
    });
    await flow.confirm(flow.challenge!.token);
    expect(flow.state.status).toBe("applied");
    expect(bodies[2]).toEqual({
      table_name: "users",
      column: { name: "age", data_type: "integer" },
      dry_run: false,
      apply_mode: "now",
      confirmed: true,
      confirm_token: "cf_9",
      base_schema_epoch: 4,
    });
  });

  it("STALE_SCHEMA (a blocked 200): refetches, then previews again with the newer epoch", async () => {
    const bodies = route([
      submitted({ status: "blocked", code: "STALE_SCHEMA", current_schema_epoch: 6 }),
    ]);
    const onStale = vi.fn();
    const { flow } = makeFlow({ onStale });
    await submit(flow);
    expect(onStale).toHaveBeenCalledWith(6);
    expect(flow.state.status).toBe("previewed");
    expect(bodies.at(-1)).toMatchObject({ dry_run: true, base_schema_epoch: 6 });
  });

  it('status "refresh-needed": same as STALE_SCHEMA', async () => {
    route([submitted({ status: "refresh-needed", current_schema_epoch: 5 })]);
    const onStale = vi.fn();
    const { flow } = makeFlow({ onStale });
    await submit(flow);
    expect(onStale).toHaveBeenCalledWith(5);
    expect(flow.state.status).toBe("previewed");
  });

  it("re-previews once by itself, then waits for the person when the schema keeps moving", async () => {
    route([], () => preview({ code: "STALE_SCHEMA" }));
    const onStale = vi.fn();
    const { flow } = makeFlow({ onStale });
    await flow.preview();
    expect(onStale).toHaveBeenCalledOnce();
    expect(flow.state.status).toBe("stale");
  });

  it("keeps saying the preview was replaced until the person acts again", async () => {
    route([submitted({ status: "blocked", code: "STALE_SCHEMA", current_schema_epoch: 6 })]);
    const { flow } = makeFlow();
    await submit(flow);
    expect(flow.state.status).toBe("previewed");
    expect(flow.replaced).toBe("schema_changed");
    flow.edit();
    expect(flow.replaced).toBeNull();
  });

  it("READ_ONLY_CONNECTION (403): blocks with the hint, role and missing privileges", async () => {
    route([
      problem(403, {
        code: "READ_ONLY_CONNECTION",
        detail: {
          code: "READ_ONLY_CONNECTION",
          message: "ALTER TABLE requires write access.",
          hint: "Connect with a role that can ALTER.",
          current_role: "readonly_user",
          missing_privileges: ["ALTER"],
        } as never,
      }),
    ]);
    const { flow } = makeFlow();
    await submit(flow);
    expect(flow.state).toMatchObject({
      status: "blocked",
      blocked: {
        kind: "read_only",
        hint: "Connect with a role that can ALTER.",
        currentRole: "readonly_user",
        missingPrivileges: ["ALTER"],
      },
    });
  });

  it("MIGRATION_REGISTRATION_REQUIRED: offers only pending, and resubmits with it", async () => {
    const bodies = route([
      problem(409, { code: "MIGRATION_REGISTRATION_REQUIRED" }),
      submitted({ status: "pending", migration_id: "mig_8" }),
    ]);
    const { flow } = makeFlow();
    await submit(flow, "now");
    expect(flow.offer?.modes).toEqual(["pending"]);
    await flow.submit("pending");
    expect(bodies.at(-1)).toMatchObject({ dry_run: false, apply_mode: "pending" });
    expect(flow.state.status).toBe("pending");
  });

  it("ENUM_VALUE_DROP_UNSUPPORTED: blocks with the explanation", async () => {
    route([submitted({ status: "blocked", code: "ENUM_VALUE_DROP_UNSUPPORTED" })]);
    const { flow } = makeFlow();
    await submit(flow);
    expect(flow.state).toMatchObject({ status: "blocked", blocked: { kind: "enum_value_drop" } });
  });

  it('status "blocked" or "failed" with error: keeps the message, the error and the draft', async () => {
    route([
      submitted({
        status: "blocked",
        code: "OUTSIDE_APPLY_WINDOW",
        message: "Outside window",
        error: "e1",
      }),
      submitted({ status: "failed", message: "Apply failed", error: "column exists" }),
    ]);
    const { flow } = makeFlow();
    await submit(flow);
    expect(flow.state).toMatchObject({
      status: "blocked",
      blocked: {
        kind: "refused",
        code: "OUTSIDE_APPLY_WINDOW",
        message: "Outside window",
        error: "e1",
      },
    });
    await submit(flow);
    expect(flow.state).toMatchObject({
      status: "failed",
      failure: { kind: "answer", message: "Apply failed", error: "column exists" },
    });
  });

  it("422 field errors: placed by request path", async () => {
    route([
      problem(422, {
        code: "VALIDATION_ERROR",
        detail: [
          {
            loc: ["body", "column", "name"],
            field: "column.name",
            msg: "Name is taken",
            message: "Name is taken",
            type: "value_error",
          },
        ],
      }),
    ]);
    const { flow } = makeFlow();
    await submit(flow);
    expect(flow.state.status).toBe("failed");
    expect(flow.fieldErrors).toEqual({ "column.name": ["Name is taken"] });
  });
});

describe("SchemaChangeFlow: the epoch the change was previewed at (C44)", () => {
  it("submits and confirms with the previewed epoch, even after the page reads a newer one", async () => {
    const bodies = route([
      submitted({
        requires_confirmation: true,
        warnings: [
          { code: "CONFIRMATION_CHALLENGE", confirm_token: "cf_1", expires_in_seconds: 600 },
        ],
      }),
      submitted({ status: "applied" }),
    ]);
    let live = 4;
    const { flow } = makeFlow({ epoch: () => live });
    await flow.preview();
    live = 5;
    await flow.submit("now");
    expect(flow.state.status).toBe("needs_confirmation");
    live = 6;
    await flow.confirm(flow.challenge!.token);
    expect(bodies.map((b) => b.base_schema_epoch)).toEqual([4, 4, 4]);
  });

  it("refuses with schema_state_unknown and sends nothing while the epoch is unknown", async () => {
    const bodies = route([]);
    const { flow } = makeFlow({ epoch: () => null });
    expect(flow.access).toMatchObject({
      allowed: false,
      blocker: { code: "schema_state_unknown" },
      presentation: "disabled",
    });
    expect(flow.retryEpoch).toBeUndefined();
    await flow.preview();
    expect(bodies).toEqual([]);
    expect(flow.state.status).toBe("draft");
  });

  it("offers to read the epoch again when the read failed", () => {
    const retry = vi.fn();
    const { flow } = makeFlow({ epoch: () => null, epochRead: { failed: () => true, retry } });
    expect(flow.access).toMatchObject({
      allowed: false,
      blocker: { code: "schema_state_unknown" },
    });
    flow.retryEpoch!();
    expect(retry).toHaveBeenCalledOnce();
  });

  it("puts the caller's own refusal first", () => {
    const refused: Access = {
      allowed: false,
      blocker: { code: "read_only_connection", label: "Read only" },
      presentation: "disabled",
    };
    const { flow } = makeFlow({ epoch: () => null, access: () => refused });
    expect(flow.access).toBe(refused);
  });
});
