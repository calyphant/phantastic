import { http, HttpResponse } from "msw";
import { handle, op, problem } from "#lib/testing/api/handlers.ts";
import { avatarOptions } from "#lib/testing/api/fixtures/account.ts";
import { workspaces } from "#lib/testing/api/fixtures/teams.ts";
import { onboardingIncomplete } from "#lib/testing/api/fixtures/users.ts";
import type { NotificationResponse } from "#lib/api/index.ts";
import { onboardingOf, PASSWORD, preferencesOf, resetState, state, workspacesOf } from "./state.ts";
import { connectionHandlers } from "./connection-handlers.ts";
import { closeAll, dropAll, emit, snapshot } from "./socket-hub.ts";
import { migrationHandlers, resetMigrations } from "./migration-handlers.ts";
import { promotionHandlers, resetPromotion } from "./promotion-handlers.ts";
import { schemaHandlers } from "./schema-handlers.ts";
import { resetSchemaWrites } from "./schema-writes.ts";
import { aiHandlers, resetAiMock } from "./ai-handlers.ts";
import { queryHandlers, resetQueryMock } from "./query-handlers.ts";
import { backupHandlers, resetBackupsMock } from "./backup-handlers.ts";
import { importHandlers, resetImportMock } from "./import-handlers.ts";
import { monitoringHandlers, resetMonitoringMock } from "./monitoring-handlers.ts";
import { resetTables, tableHandlers } from "./table-handlers.ts";
import { workspaceHandlers } from "./workspace-handlers.ts";

// The backend as e2e sees it: the typed handlers from `src/lib/testing/api` over the shared
// fixtures (F15, C2). The production build's server code calls this from another process, which
// the in-process msw of the unit specs cannot reach (task 79).

export { PASSWORD };
const userByEmail = (email: string) => [...state.users.values()].find((u) => u.email === email);

const b64 = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");

/** An unsigned JWT with the claims the console reads (`exp`, `workspace_id`) and the user. */
function token(sub: string, workspaceId: string | null = null): string {
  const claims = { sub, workspace_id: workspaceId, exp: Math.floor(Date.now() / 1000) + 900 };
  return `${b64({ alg: "none", typ: "JWT" })}.${b64(claims)}.mock`;
}

function claimsOf(request: {
  headers: Headers;
}): { sub?: string; workspace_id?: string | null } | null {
  const bearer = request.headers.get("authorization")?.replace(/^Bearer /, "");
  const payload = bearer?.split(".")[1];
  if (!payload) return null;
  try {
    return JSON.parse(Buffer.from(payload, "base64url").toString());
  } catch {
    return null;
  }
}

/** The user of an account-scoped token; account routes refuse a workspace token (auth.md). */
function accountSub(request: { headers: Headers }): string | null {
  const claims = claimsOf(request);
  if (!claims?.sub || claims.workspace_id) return null;
  return state.users.has(claims.sub) ? claims.sub : null;
}

function slotsOf(userId: string) {
  const total = state.users.get(userId)?.workspace_slots_total ?? 0;
  const owned = workspacesOf(userId).filter((w) => w.role === "owner").length;
  return {
    active_owned_workspace_count: owned,
    requires_onboarding: false,
    workspace_slots_remaining: Math.max(0, total - owned),
    workspace_slots_total: total,
  };
}

const inbox = (userId: string): NotificationResponse[] => {
  let rows = state.notifications.get(userId);
  if (!rows) state.notifications.set(userId, (rows = []));
  return rows;
};

/** Pinned first, then newest first, as `GET /notifications` sorts (notifications.md). */
/** The list order (notifications.md): pinned first unless asked not to, then the sort timestamp
 * with missing values last, then id. */
function sortRows(rows: NotificationResponse[], q: URLSearchParams) {
  const field = q.get("sort") === "deleted_at" ? "deleted_at" : "created_at";
  const asc = q.get("direction") === "asc";
  const pinnedFirst = q.get("pinned_first") !== "false";
  return [...rows].sort((a, b) => {
    if (pinnedFirst && a.is_pinned !== b.is_pinned) return a.is_pinned ? -1 : 1;
    const x = a[field];
    const y = b[field];
    if (x !== y) {
      if (x === null) return 1;
      if (y === null) return -1;
      return asc ? x.localeCompare(y) : y.localeCompare(x);
    }
    return a.id.localeCompare(b.id);
  });
}

/** One row action: 404 when the row is gone or not in the state the action needs (D13). */
function rowAction(
  request: { headers: Headers },
  params: Record<string, string | readonly string[] | undefined>,
  act: (row: NotificationResponse) => object | null
): never {
  const sub = accountSub(request);
  if (!sub) return unauthorized() as never;
  const row = inbox(sub).find((n) => n.id === params.notification_id);
  const answer = row ? act(row) : null;
  return (
    answer ? HttpResponse.json(answer) : detailProblem(404, "Notification not found.")
  ) as never;
}

const unauthorized = () =>
  HttpResponse.json(
    { code: "unauthorized", error: "Not authenticated", detail: "Not authenticated" },
    { status: 401 }
  );

const pairFor = (sub: string, workspaceId: string | null = null) => ({
  access_token: token(sub, workspaceId),
  refresh_token: `refresh:${sub}`,
  token_type: "bearer" as const,
});

/** Email links in e2e: a token's prefix says how the backend answers it. */
const answerToken = (token: string) =>
  token.startsWith("spent") ? 400 : token.startsWith("busy") ? 409 : 0;

/** An address with this local part is rate limited, with a 30 second wait. */
const rateLimited = (email: string) => email.startsWith("ratelimited@");

const detailProblem = (status: number, detail: unknown, retryAfter?: number) =>
  new Response(JSON.stringify({ detail }), {
    status,
    headers: {
      "content-type": "application/json",
      ...(retryAfter ? { "retry-after": String(retryAfter) } : {}),
    },
  });

/** Sign-up always answers the same; this one signs up an account that is not verified yet. */
export const PENDING_EMAIL = "pending@example.com";
/** An account an operator disabled: the right password still cannot enter (auth.md). */
export const INACTIVE_EMAIL = "inactive@example.com";

/** A login 403 as openapi.json `ForbiddenErrorResponse` declares it: `detail` is an object. */
const loginRefused = (code: string, message: string, extra: Record<string, unknown> = {}) =>
  problem(403, {
    code,
    error: message,
    detail: { code, message, ...extra },
    request_id: "mock",
  } as never);

export const handlers = [
  http.all("*", ({ request }) =>
    state.failing.has(new URL(request.url).pathname)
      ? HttpResponse.json({ detail: "Temporarily unavailable." }, { status: 503 })
      : undefined
  ),
  // First, so `GET /connections/summary` is not read as a connection id by the route below.
  ...workspaceHandlers({
    token,
    claimsOf,
    unauthorized,
    detailProblem,
    connections: () => state.connections,
  }),
  ...connectionHandlers({ claimsOf, unauthorized }),
  // Before tableHandlers so /tables/{id}/import/* is not matched as /:schema/:table.
  ...importHandlers({ claimsOf, unauthorized }),
  ...tableHandlers({ claimsOf, unauthorized }),
  ...schemaHandlers({ claimsOf, unauthorized }),
  ...promotionHandlers({ claimsOf, unauthorized }),
  // After the promotion handlers, so `/migrations/environments` and
  // `/migrations/promotion-runs/{id}` are not read as a connection id (task 64).
  ...migrationHandlers({ claimsOf, unauthorized }),
  ...backupHandlers({ claimsOf, unauthorized }),
  ...monitoringHandlers({ claimsOf, unauthorized }),

  handle(op.loginApiV1AuthLoginPost, async ({ request }) => {
    const body = (await request.json()) as { email: string; password: string };
    const user = userByEmail(body.email);
    if (body.email === PENDING_EMAIL) {
      return problem(401, { code: "INVALID_CREDENTIALS", error: "Invalid email or password." });
    }
    if (body.email === INACTIVE_EMAIL && body.password === PASSWORD) {
      return loginRefused("ACCOUNT_INACTIVE", "Account is inactive.");
    }
    if (!user || body.password !== state.passwords.get(user.id)) {
      return problem(401, { code: "INVALID_CREDENTIALS", error: "Invalid email or password" });
    }
    return pairFor(user.id);
  }),

  handle(op.refreshTokensApiV1AuthRefreshPost, async ({ request }) => {
    const body = (await request.json()) as { refresh_token: string; workspace_id: string | null };
    const sub = body.refresh_token.replace(/^refresh:/, "");
    if (!state.users.has(sub)) return unauthorized();
    if (body.workspace_id && !state.memberOf.get(sub)?.has(body.workspace_id)) {
      return problem(403, {
        code: "FORBIDDEN",
        error: "Not a member of this active workspace.",
        detail: { code: "FORBIDDEN", message: "Not a member of this active workspace." },
        request_id: "mock",
      });
    }
    return pairFor(sub, body.workspace_id);
  }),

  handle(op.logoutApiV1AuthLogoutPost, () => undefined),

  handle(op.getCurrentUserProfileApiV1UsersMeGet, ({ request }) => {
    const user = state.users.get(accountSub(request) ?? "");
    return user ?? unauthorized();
  }),

  handle(op.listWorkspacesApiV1TeamsWorkspacesGet, ({ request }) => {
    const sub = accountSub(request);
    if (!sub) return unauthorized();
    return { workspaces: workspacesOf(sub) };
  }),

  handle(op.registerApiV1AuthRegisterPost, async ({ request }) => {
    const body = (await request.json()) as { email: string };
    if (rateLimited(body.email)) {
      return detailProblem(429, "Registration temporarily unavailable.", 30) as never;
    }
    return {
      message: "If the email is valid, a verification link has been sent.",
      requires_verification: true,
    };
  }),

  handle(op.resendVerificationApiV1AuthResendVerificationPost, async ({ request }) => {
    const body = (await request.json()) as { email: string };
    if (rateLimited(body.email))
      return detailProblem(429, "Too many resend requests.", 30) as never;
    return { message: "If the email can be used, a link was sent." };
  }),

  handle(op.forgotPasswordApiV1AuthForgotPasswordPost, async ({ request }) => {
    const body = (await request.json()) as { email: string };
    if (rateLimited(body.email)) {
      return detailProblem(429, "Too many password reset requests.", 30) as never;
    }
    return undefined;
  }),

  handle(op.resetPasswordApiV1AuthResetPasswordPost, async ({ request }) => {
    const body = (await request.json()) as { token: string };
    return answerToken(body.token) === 400
      ? (detailProblem(400, "Invalid or expired reset token.") as never)
      : undefined;
  }),

  // Verification hands back a token scoped to the new default workspace, as the real route does.
  handle(op.verifyEmailApiV1AuthVerifyEmailPost, async ({ request }) => {
    const body = (await request.json()) as { token: string };
    const answer = answerToken(body.token);
    if (answer === 400) {
      return detailProblem(400, "Verification token is invalid or has expired.") as never;
    }
    if (answer === 409) {
      return detailProblem(
        409,
        "Verification is already in progress. Please retry shortly."
      ) as never;
    }
    return pairFor(onboardingIncomplete.id, workspaces.owner.id);
  }),

  handle(op.confirmEmailChangeApiV1AuthChangeEmailConfirmPost, async ({ request }) => {
    const body = (await request.json()) as { token: string };
    return answerToken(body.token) === 400
      ? (detailProblem(400, "Invalid or expired email change token.") as never)
      : undefined;
  }),

  // ── Account (users.md, auth.md) ──────────────────────────────────────────────────────────

  handle(op.changePasswordApiV1AuthChangePasswordPost, async ({ request }) => {
    const sub = accountSub(request);
    if (!sub) return unauthorized();
    const body = (await request.json()) as { old_password: string; new_password: string };
    if (body.old_password !== state.passwords.get(sub)) {
      return detailProblem(401, "Invalid current password.") as never;
    }
    if (body.new_password === body.old_password) {
      return detailProblem(
        400,
        "New password must be different from the current password."
      ) as never;
    }
    state.passwords.set(sub, body.new_password);
    return pairFor(sub);
  }),

  handle(op.requestEmailChangeApiV1AuthChangeEmailRequestPost, async ({ request }) => {
    const sub = accountSub(request);
    if (!sub) return unauthorized();
    const body = (await request.json()) as { current_password: string; new_email: string };
    if (body.current_password !== state.passwords.get(sub)) {
      return detailProblem(401, "Invalid current password.") as never;
    }
    return { message: "If the address can be used, a confirmation link was sent." };
  }),

  handle(op.logoutAllApiV1AuthLogoutAllPost, ({ request }) =>
    accountSub(request) ? undefined : unauthorized()
  ),

  handle(op.updateUserProfileApiV1UsersMePatch, async ({ request }) => {
    const sub = accountSub(request);
    const user = sub ? state.users.get(sub) : undefined;
    if (!sub || !user) return unauthorized();
    const body = (await request.json()) as { full_name?: string; platform_avatar_slug?: string };
    if (body.full_name !== undefined) {
      const name = body.full_name.trim();
      if (name.length < 1 || name.length > 120) {
        return problem(422, {
          code: "VALIDATION_ERROR",
          error: "Invalid name",
          detail: [{ loc: ["body", "full_name"], msg: "Name must be 1 to 120 characters." }],
        } as never);
      }
      user.full_name = name;
      const steps = state.onboarding.get(sub);
      if (steps) steps.name = true;
    }
    if (body.platform_avatar_slug !== undefined) {
      const option = avatarOptions.find((a) => a.slug === body.platform_avatar_slug);
      if (!option) return detailProblem(400, "Unknown avatar.") as never;
      user.avatar = {
        source: "platform",
        platform_avatar_slug: option.slug,
        url: option.avatar_url,
      };
      user.avatar_url = option.avatar_url;
    }
    return user;
  }),

  handle(op.deleteAccountApiV1UsersMeDelete, ({ request }) => {
    const sub = accountSub(request);
    if (!sub) return unauthorized();
    if (workspacesOf(sub).some((w) => w.role === "owner")) {
      return detailProblem(
        409,
        "You are the only owner of one or more workspaces. Transfer ownership to another member or delete the workspace before deleting your account."
      ) as never;
    }
    state.users.delete(sub);
    return undefined;
  }),

  handle(op.getMyOnboardingApiV1UsersMeOnboardingGet, ({ request }) => {
    const sub = accountSub(request);
    return sub ? onboardingOf(sub) : unauthorized();
  }),

  handle(op.completeMyOnboardingApiV1UsersMeOnboardingCompletePost, ({ request }) => {
    const sub = accountSub(request);
    const user = sub ? state.users.get(sub) : undefined;
    if (!sub || !user) return unauthorized();
    const now = onboardingOf(sub);
    if (!now.complete) {
      return detailProblem(409, {
        code: "ONBOARDING_INCOMPLETE",
        next_step: now.next_step,
      }) as never;
    }
    user.onboarding_completed_at ??= new Date().toISOString();
    user.onboarded = true;
    return onboardingOf(sub);
  }),

  handle(op.getAvatarOptionsApiV1UsersAvatarOptionsGet, ({ request }) =>
    accountSub(request) ? { avatars: avatarOptions } : unauthorized()
  ),

  handle(op.uploadCustomAvatarApiV1UsersMeAvatarPost, async ({ request }) => {
    const sub = accountSub(request);
    const user = sub ? state.users.get(sub) : undefined;
    if (!sub || !user) return unauthorized();
    const file = (await request.formData()).get("file");
    if (!(file instanceof Blob)) return detailProblem(422, "A file is required.") as never;
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      return detailProblem(415, "Unsupported image type.") as never;
    }
    if (file.size > 5 * 1024 * 1024) return detailProblem(413, "Image too large.") as never;
    const url = `data:${file.type};base64,${Buffer.from(await file.arrayBuffer()).toString("base64")}`;
    user.avatar = { source: "custom", platform_avatar_slug: null, url };
    user.avatar_url = url;
    return user;
  }),

  handle(op.deleteCustomAvatarApiV1UsersMeAvatarDelete, ({ request }) => {
    const sub = accountSub(request);
    const user = sub ? state.users.get(sub) : undefined;
    if (!sub || !user) return unauthorized();
    user.avatar = null;
    user.avatar_url = null;
    return user;
  }),

  handle(op.getUserPreferencesApiV1UsersMePreferencesGet, ({ request }) => {
    const sub = accountSub(request);
    return sub ? preferencesOf(sub) : unauthorized();
  }),

  handle(op.updateUserPreferencesApiV1UsersMePreferencesPatch, async ({ request }) => {
    const sub = accountSub(request);
    if (!sub) return unauthorized();
    const body = (await request.json()) as { updates?: Record<string, unknown> };
    const updates = body.updates ?? {};
    const allowed = [
      "theme",
      "default_schema",
      "auto_save_queries",
      "show_row_counts",
      "notifications",
    ];
    const unknown = Object.keys(updates).filter((k) => !allowed.includes(k));
    if (Object.keys(updates).length === 0 || unknown.length > 0) {
      return problem(422, {
        code: "VALIDATION_ERROR",
        error: "Invalid preferences",
        detail: [{ loc: ["body", "updates"], msg: "Invalid preference update." }],
      } as never);
    }
    const current = preferencesOf(sub);
    const { notifications, ...rest } = updates as { notifications?: Record<string, boolean> };
    Object.assign(current, rest);
    if (notifications) Object.assign(current.notifications, notifications);
    return current;
  }),

  handle(op.listUserApiKeysApiV1UsersMeApiKeysGet, ({ request }) => {
    // A workspace token lists that workspace's keys; an account token lists them all (users.md).
    const claims = claimsOf(request);
    if (claims?.sub && claims.workspace_id && state.users.has(claims.sub)) {
      const keys = state.apiKeys.get(claims.sub) ?? [];
      return { api_keys: keys.filter((k) => k.workspace_id === claims.workspace_id) };
    }
    const sub = accountSub(request);
    return sub ? { api_keys: state.apiKeys.get(sub) ?? [] } : unauthorized();
  }),

  handle(op.revokeUserApiKeyApiV1UsersMeApiKeysKeyIdDelete, ({ request, params }) => {
    const sub = accountSub(request);
    if (!sub) return unauthorized();
    const keys = state.apiKeys.get(sub) ?? [];
    const left = keys.filter((k) => k.id !== params.key_id);
    if (left.length === keys.length) return detailProblem(404, "API key not found.") as never;
    state.apiKeys.set(sub, left);
    return undefined;
  }),

  handle(op.revokeAllUserApiKeysApiV1UsersMeApiKeysDelete, ({ request }) => {
    const sub = accountSub(request);
    if (!sub) return unauthorized();
    const keys = state.apiKeys.get(sub) ?? [];
    state.apiKeys.set(sub, []);
    return { revoked: keys.length };
  }),

  // ── Workspaces and slots (teams.md, billing.md) ──────────────────────────────────────────

  handle(op.workspaceSlotsApiV1BillingWorkspaceSlotsGet, ({ request }) => {
    const sub = accountSub(request);
    return sub ? slotsOf(sub) : unauthorized();
  }),

  handle(op.createWorkspaceEndpointApiV1TeamsWorkspacesPost, async ({ request }) => {
    const sub = accountSub(request);
    if (!sub) return unauthorized();
    const body = (await request.json()) as { name: string };
    const name = (body.name ?? "").trim();
    if (name.length < 1 || name.length > 120) {
      return problem(422, {
        code: "VALIDATION_ERROR",
        error: "Invalid name",
        detail: [{ loc: ["body", "name"], msg: "Name must be 1 to 120 characters." }],
      } as never);
    }
    const key = request.headers.get("idempotency-key")?.trim();
    const replay = key ? state.creates.get(`${sub}:${key}`) : undefined;
    if (replay) {
      if (replay.name !== name) {
        return problem(409, {
          code: "IDEMPOTENCY_KEY_REUSED",
          error: "This Idempotency-Key was already used to create a different workspace.",
        });
      }
      return new Response(JSON.stringify(replay), {
        status: 201,
        headers: { "content-type": "application/json" },
      });
    }
    if (slotsOf(sub).workspace_slots_remaining <= 0) {
      return problem(403, {
        code: "ENTITLEMENT_EXCEEDED",
        error: "No workspace slot left. Buy a slot to create another workspace.",
      });
    }
    const id = crypto.randomUUID();
    const slug = `${name.toLowerCase().replace(/\W+/g, "-").replace(/^-|-$/g, "")}-${id.slice(0, 6)}`;
    const created = {
      id,
      name,
      slug,
      subdomain: null,
      role: "owner" as const,
      billing_tier: "explorer" as const,
      created_at: new Date().toISOString(),
    };
    state.workspaces.set(id, created);
    state.owners.set(id, sub);
    if (key) state.creates.set(`${sub}:${key}`, created);
    let mine = state.memberOf.get(sub);
    if (!mine) state.memberOf.set(sub, (mine = new Set()));
    mine.add(id);
    return new Response(JSON.stringify(created), {
      status: 201,
      headers: { "content-type": "application/json" },
    });
  }),

  // ── Notifications (notifications.md) ─────────────────────────────────────────────────────

  handle(op.listUserNotificationsApiV1NotificationsGet, ({ request }) => {
    const sub = accountSub(request);
    if (!sub) return unauthorized();
    const url = new URL(request.url);
    const q = url.searchParams;
    const limit = Math.min(Number(q.get("limit") ?? 50) || 50, 100);
    const offset = Number(q.get("offset") ?? 0) || 0;
    let rows = sortRows(inbox(sub), q);
    const deleted =
      q.get("deleted") ?? (q.get("include_deleted") === "true" ? "include" : "exclude");
    if (deleted === "exclude") rows = rows.filter((n) => n.deleted_at === null);
    if (deleted === "only") rows = rows.filter((n) => n.deleted_at !== null);
    const pinned = q.get("pinned");
    if (pinned !== null) rows = rows.filter((n) => n.is_pinned === (pinned === "true"));
    if (q.get("unread_only") === "true") rows = rows.filter((n) => !n.read);
    const kind = q.get("kind");
    if (kind) rows = rows.filter((n) => n.kind === kind);
    const page = rows.slice(offset, offset + limit);
    return new Response(JSON.stringify(page), {
      status: 200,
      headers: {
        "content-type": "application/json",
        "x-total-count": String(rows.length),
        "x-has-more": String(offset + limit < rows.length),
      },
    });
  }),

  handle(op.getUnreadCountApiV1NotificationsUnreadCountGet, ({ request }) => {
    const sub = accountSub(request);
    if (!sub) return unauthorized();
    return { unread: inbox(sub).filter((n) => !n.read && n.deleted_at === null).length };
  }),

  handle(op.markNotificationReadApiV1NotificationsNotificationIdReadPatch, ({ request, params }) =>
    rowAction(request, params, (n) => (n.deleted_at ? null : ((n.read = true), { read: true })))
  ),

  handle(
    op.markNotificationUnreadApiV1NotificationsNotificationIdUnreadPatch,
    ({ request, params }) =>
      rowAction(request, params, (n) => (n.deleted_at ? null : ((n.read = false), { read: false })))
  ),

  handle(
    op.toggleNotificationPinApiV1NotificationsNotificationIdPinPatch,
    async ({ request, params }) => {
      const body = (await request.clone().json()) as { pin_state: boolean };
      return rowAction(request, params, (n) =>
        n.deleted_at ? null : ((n.is_pinned = body.pin_state), { is_pinned: body.pin_state })
      );
    }
  ),

  // Before the per-id delete: `/notifications/trash` would otherwise match `{notification_id}`.
  handle(op.emptyNotificationTrashApiV1NotificationsTrashDelete, ({ request }) => {
    const sub = accountSub(request);
    if (!sub) return unauthorized();
    const rows = inbox(sub);
    const kept = rows.filter((n) => n.deleted_at === null);
    state.notifications.set(sub, kept);
    return { purged: rows.length - kept.length };
  }),

  handle(
    op.softDeleteUserNotificationApiV1NotificationsNotificationIdDelete,
    ({ request, params }) =>
      rowAction(request, params, (n) =>
        n.deleted_at ? null : ((n.deleted_at = new Date().toISOString()), { archived: true })
      )
  ),

  handle(
    op.restoreUserNotificationApiV1NotificationsNotificationIdRestorePatch,
    ({ request, params }) =>
      rowAction(request, params, (n) =>
        n.deleted_at ? ((n.deleted_at = null), { restored: true }) : null
      )
  ),

  handle(
    op.hardDeleteUserNotificationApiV1NotificationsNotificationIdHardDelete,
    ({ request, params }) => {
      const sub = accountSub(request);
      if (!sub) return unauthorized();
      const rows = inbox(sub);
      const index = rows.findIndex((n) => n.id === params.notification_id && n.deleted_at);
      if (index < 0) return detailProblem(404, "Notification not found.") as never;
      rows.splice(index, 1);
      return undefined;
    }
  ),

  handle(op.markAllNotificationsReadApiV1NotificationsReadAllPatch, ({ request }) => {
    const sub = accountSub(request);
    if (!sub) return unauthorized();
    let updated = 0;
    for (const n of inbox(sub)) {
      if (!n.read && n.deleted_at === null) {
        n.read = true;
        updated++;
      }
    }
    return { updated };
  }),

  // Test control: a path answers 503 until the next reset or until it is healed. `page.route`
  // reaches only the browser; this also fails the reads a page's server `load` makes.
  http.post("*/__mock/fail", async ({ request }) => {
    const { path, on } = (await request.json()) as { path: string; on: boolean };
    if (on) state.failing.add(path);
    else state.failing.delete(path);
    return new HttpResponse(null, { status: 204 });
  }),

  // Test controls for the workspace socket (`socket-hub.ts`): push a frame, close with a code,
  // and read how many sockets are open and what their browsers sent.
  http.post("*/__mock/ws/emit", async ({ request }) => {
    const { workspaceId, frame } = (await request.json()) as {
      workspaceId: string;
      frame: unknown;
    };
    return HttpResponse.json({ sent: emit(workspaceId, frame) });
  }),
  http.post("*/__mock/ws/close", async ({ request }) => {
    const { workspaceId, code } = (await request.json()) as { workspaceId: string; code: number };
    return HttpResponse.json({ closed: closeAll(workspaceId, code) });
  }),
  http.get("*/__mock/ws/:workspaceId", ({ params }) =>
    HttpResponse.json(snapshot(String(params.workspaceId)))
  ),

  ...queryHandlers,
  ...aiHandlers,

  // Test control: every e2e spec starts from the fixtures.
  http.post("*/__mock/reset", () => {
    resetState();
    resetTables();
    resetSchemaWrites();
    resetMigrations();
    resetPromotion();
    resetQueryMock();
    resetAiMock();
    resetBackupsMock();
    resetImportMock();
    resetMonitoringMock();
    dropAll();
    return new HttpResponse(null, { status: 204 });
  }),

  // Anything else is a gap in the mock, said loudly so a test does not pass on a silent 404.
  http.all("*", ({ request }) =>
    HttpResponse.json(
      { code: "mock_not_implemented", error: `${request.method} ${new URL(request.url).pathname}` },
      { status: 501 }
    )
  ),
];
