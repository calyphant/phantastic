import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, GUEST_SESSION_ENDED, SESSION_ENDED, toApiError } from "#lib/api/index.ts";
import { presentError } from "./present.ts";
import { reportSwallowed } from "./report.ts";

const captureException = vi.hoisted(() => vi.fn());
vi.mock("@sentry/sveltekit", () => ({ captureException }));

const areaMessages = { TABLE_LOCKED: () => "The table is locked." };
const read = { operation: "read" } as const;
const mutation = { operation: "mutation" } as const;

const answer = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  toApiError(
    body,
    new Response(null, { status, headers: { "x-request-id": "req-1", ...headers } })
  );

describe("presentError, one case per F4 row", () => {
  it("401 and the session codes end the session", () => {
    expect(presentError(answer(401, {}), {}, read).kind).toBe("session-ended");
    const proxied = new ApiError({ status: 401, code: SESSION_ENDED });
    expect(presentError(proxied, {}, mutation).kind).toBe("session-ended");
    const guest = new ApiError({ status: 403, code: GUEST_SESSION_ENDED });
    expect(presentError(guest, {}, read).kind).toBe("session-ended");
  });

  it("403 with a code shows its message and the backend's next actions", () => {
    const error = answer(403, {
      code: "READ_ONLY_CONNECTION",
      detail: { code: "READ_ONLY_CONNECTION", next_actions: ["switch_connection"] },
    });
    expect(presentError(error, {}, mutation)).toEqual({
      kind: "forbidden",
      message: "This connection's database role is read-only.",
      nextActions: [{ action: "switch_connection" }],
      requestId: "req-1",
    });
  });

  it("404 is the not-found state", () => {
    const presented = presentError(answer(404, { code: "CONNECTION_NOT_FOUND" }), {}, read);
    expect(presented).toMatchObject({
      kind: "not-found",
      message: "This connection no longer exists.",
    });
  });

  it.each([409, 410])("%i is a conflict with the area's message", (status) => {
    const presented = presentError(
      answer(status, { code: "TABLE_LOCKED" }),
      areaMessages,
      mutation
    );
    expect(presented).toMatchObject({
      kind: "conflict",
      code: "TABLE_LOCKED",
      message: "The table is locked.",
    });
  });

  it("413 without the envelope is too large", () => {
    const error = toApiError("<html>Payload Too Large</html>", new Response(null, { status: 413 }));
    expect(presentError(error, {}, mutation)).toEqual({
      kind: "too-large",
      message: "Too large to send in one request.",
      requestId: null,
    });
  });

  it("422 places a known field and sends the rest to the form", () => {
    const error = answer(422, {
      code: "VALIDATION_ERROR",
      detail: [
        { loc: ["body", "name"], msg: "Name is required" },
        { loc: ["body", "owner_id"], msg: "Unknown owner" },
      ],
    });
    expect(presentError(error, {}, { operation: "mutation", fields: ["name"] })).toEqual({
      kind: "fields",
      fields: { name: ["Name is required"] },
      form: ["Unknown owner"],
      requestId: "req-1",
    });
  });

  it("422 with no field problems still says the form needs fixing", () => {
    const presented = presentError(answer(422, { code: "INVALID_VALUE" }), {}, mutation);
    expect(presented).toMatchObject({
      kind: "fields",
      fields: {},
      form: ["Some values need fixing."],
    });
  });

  it("429 carries Retry-After in seconds", () => {
    const error = answer(429, { code: "RATE_LIMITED" }, { "retry-after": "12" });
    expect(presentError(error, {}, mutation)).toMatchObject({
      kind: "rate-limited",
      retryAfter: 12,
      message: "Too many requests. Try again in 12 s.",
    });
    const unbounded = presentError(answer(429, {}), {}, read);
    expect(unbounded).toMatchObject({
      retryAfter: null,
      message: "Too many requests. Try again in a moment.",
    });
  });

  it("5xx offers Retry on a read and keeps the draft on a mutation", () => {
    expect(presentError(answer(503, {}), {}, read)).toMatchObject({
      kind: "failed",
      retry: true,
      keepDraft: false,
      message: "Something went wrong.",
    });
    expect(presentError(answer(500, {}), {}, mutation)).toMatchObject({
      kind: "failed",
      retry: false,
      keepDraft: true,
    });
  });

  it("a network error offers Retry on a read", () => {
    const presented = presentError(toApiError(null), {}, read);
    expect(presented).toMatchObject({
      kind: "failed",
      retry: true,
      message: "Can't reach Calyphant. Check your connection.",
    });
  });

  it("another 4xx is the server's answer and is not retried", () => {
    expect(presentError(answer(400, { code: "BAD" }), {}, read)).toMatchObject({
      kind: "failed",
      retry: false,
    });
  });

  // Task 92: the extensions envelope and the bare `{ detail }` body both reach their row.
  it("reads the extensions envelope's code, never falling back to a failure", () => {
    const missing = answer(404, {
      error: "Extension not found.",
      code: "EXTENSION_NOT_FOUND",
      detail: { code: "EXTENSION_NOT_FOUND", message: "Extension not found." },
      request_id: "req-ext",
    });
    expect(presentError(missing, {}, read)).toMatchObject({
      kind: "not-found",
      requestId: "req-ext",
    });
    const context = answer(403, {
      error: "Workspace context is required.",
      code: "HTTP_ERROR",
      detail: "Workspace context is required.",
      request_id: "req-ext",
    });
    expect(presentError(context, {}, read).kind).toBe("forbidden");
  });

  it("reads a code nested in `detail`, and a plain-string 413 by its status", () => {
    const refused = answer(400, {
      detail: { code: "BACKUP_FILE_INVALID", message: "File must be a .calyph.gz backup file." },
    });
    expect(
      presentError(refused, { BACKUP_FILE_INVALID: () => "Not a backup." }, mutation)
    ).toMatchObject({ kind: "failed", message: "Not a backup." });
    const tooLarge = answer(413, { detail: "Payload Too Large. Ingress connection severed." });
    expect(presentError(tooLarge, {}, mutation).kind).toBe("too-large");
  });

  it("an error that is not from the API is a failure", () => {
    expect(presentError(new TypeError("x is undefined"), {}, read)).toMatchObject({
      kind: "failed",
      retry: true,
      requestId: null,
    });
  });
});

describe("presentError, unknown codes", () => {
  it.each([403, 404, 409, 500])("%i never shows the raw code or the server's text", (status) => {
    const error = answer(status, { code: "SOMETHING_NEW", error: "internal wording" });
    const presented = presentError(error, areaMessages, mutation);
    const text = JSON.stringify(presented);
    expect(text).not.toContain("internal wording");
    if ("message" in presented) expect(presented.message).not.toContain("SOMETHING_NEW");
  });

  it("an area message wins over the common one", () => {
    const own = { READ_ONLY_CONNECTION: () => "Area wording." };
    const presented = presentError(answer(403, { code: "READ_ONLY_CONNECTION" }), own, read);
    expect(presented).toMatchObject({ message: "Area wording." });
  });
});

describe("reportSwallowed", () => {
  beforeEach(() => captureException.mockClear());

  it("sends an API error's status, code and request id, never its text or detail", () => {
    const error = answer(409, {
      code: "UNIQUE_VIOLATION",
      error: "duplicate key value (email)=(ada@example.com)",
      detail: { value: "ada@example.com" },
    });
    reportSwallowed(error, { area: "tables", action: "save-row" });
    const [sent, hint] = captureException.mock.calls[0];
    expect(sent.message).toBe("ApiError 409 UNIQUE_VIOLATION");
    expect(JSON.stringify({ sent: sent.message, hint })).not.toContain("ada@example.com");
    expect(hint).toEqual({
      tags: { area: "tables", action: "save-row", status: "409", code: "UNIQUE_VIOLATION" },
      extra: { requestId: "req-1" },
    });
  });

  it("redacts URLs in other errors and keeps their name", () => {
    reportSwallowed(new TypeError("fetch https://x.test/invite/abc?token=s3cret failed"), {
      area: "workspace",
      action: "accept-invite",
    });
    const [sent] = captureException.mock.calls[0];
    expect(sent.name).toBe("TypeError");
    expect(sent.message).not.toContain("s3cret");
    expect(sent.stack ?? "").not.toContain("s3cret");
  });

  it("sends only the type of a thrown non-error", () => {
    reportSwallowed({ sql: "select secret" }, { area: "query", action: "run" });
    expect(captureException.mock.calls[0][0].message).toBe("Non-error thrown: object");
  });
});

describe("presentError, INSUFFICIENT_ROLE", () => {
  const refusal = (required: string | null, allowed: string[], current: string | null = "viewer") =>
    answer(403, {
      code: "INSUFFICIENT_ROLE",
      error: "Requires a role.",
      detail: {
        code: "INSUFFICIENT_ROLE",
        message: "Requires a role.",
        required_role: required,
        current_role: current,
        allowed_roles: allowed,
      },
    });
  const message = (error: ApiError, own = {}) => {
    const presented = presentError(error, own, mutation);
    return presented.kind === "forbidden" ? presented.message : presented.kind;
  };

  it("names the minimum role when every role above it is allowed", () => {
    expect(message(refusal("editor", ["owner", "admin", "editor"]))).toBe(
      "This needs the Editor role or higher."
    );
  });

  it("names the set in full when it has gaps, highest first", () => {
    expect(message(refusal("editor", ["editor", "owner"]))).toBe(
      "This needs one of these roles: Owner and Editor."
    );
  });

  it("says no role can when none is required or allowed", () => {
    expect(message(refusal(null, [], "admin"))).toBe("No workspace role can do this.");
  });

  it("falls back to the common wording when the detail does not hold the roles", () => {
    expect(message(answer(403, { code: "INSUFFICIENT_ROLE", detail: "Requires editor" }))).toBe(
      "Your role does not allow this."
    );
  });

  it("lets an area word it itself", () => {
    const own = { INSUFFICIENT_ROLE: () => "Area wording." };
    expect(message(refusal("editor", ["owner", "admin", "editor"]), own)).toBe("Area wording.");
  });
});
