import { http, HttpResponse } from "msw";
import { handle, op, problem } from "#lib/testing/api/handlers.ts";
import {
  baselineRequiredConnection,
  readOnlyConnection,
  readWriteConnection,
} from "#lib/testing/api/fixtures/connections.ts";
import { workspaces } from "#lib/testing/api/fixtures/teams.ts";
import { onboardingIncomplete, signedInUser, superadmin } from "#lib/testing/api/fixtures/users.ts";

// The backend as e2e sees it: the typed handlers from `src/lib/testing/api` over the shared
// fixtures (F15, C2). The production build's server code calls this from another process, which
// the in-process msw of the unit specs cannot reach (task 79).

const USERS = [signedInUser, superadmin, onboardingIncomplete];
/** Every e2e user may sign in with this password; any other is refused like a wrong one. */
export const PASSWORD = "correct horse battery staple";
const CONNECTIONS = [readWriteConnection, readOnlyConnection, baselineRequiredConnection];
/** Who belongs where: the signed-in user is in every fixture workspace, nobody else in any. */
const MEMBER_OF = new Map([[signedInUser.id, new Set(Object.values(workspaces).map((w) => w.id))]]);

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

export const handlers = [
  handle(op.loginApiV1AuthLoginPost, async ({ request }) => {
    const body = (await request.json()) as { email: string; password: string };
    const user = USERS.find((u) => u.email === body.email);
    if (body.email === PENDING_EMAIL && body.password === PASSWORD) {
      return problem(403, {
        code: "ACCOUNT_PENDING_VERIFICATION",
        error: "Account is pending verification. Please check your email.",
        detail: { requires_verification: true },
      } as never);
    }
    if (!user || body.password !== PASSWORD) {
      return problem(401, { code: "INVALID_CREDENTIALS", error: "Invalid email or password" });
    }
    return pairFor(user.id);
  }),

  handle(op.refreshTokensApiV1AuthRefreshPost, async ({ request }) => {
    const body = (await request.json()) as { refresh_token: string; workspace_id: string | null };
    const sub = body.refresh_token.replace(/^refresh:/, "");
    if (!USERS.some((u) => u.id === sub)) return unauthorized();
    if (body.workspace_id && !MEMBER_OF.get(sub)?.has(body.workspace_id)) {
      return problem(403, { code: "forbidden", error: "Not a member of this active workspace." });
    }
    return pairFor(sub, body.workspace_id);
  }),

  handle(op.logoutApiV1AuthLogoutPost, () => undefined),

  handle(op.getCurrentUserProfileApiV1UsersMeGet, ({ request }) => {
    const user = USERS.find((u) => u.id === claimsOf(request)?.sub);
    return user ?? unauthorized();
  }),

  handle(op.listWorkspacesApiV1TeamsWorkspacesGet, ({ request }) => {
    const sub = claimsOf(request)?.sub;
    if (!sub) return unauthorized();
    const mine = MEMBER_OF.get(sub) ?? new Set();
    return { workspaces: Object.values(workspaces).filter((w) => mine.has(w.id)) };
  }),

  handle(op.getConnectionApiV1ConnectionsConnectionIdGet, ({ request, params }) => {
    if (!claimsOf(request)?.workspace_id) return unauthorized();
    const found = CONNECTIONS.find((c) => c.id === params.connection_id);
    return found ?? problem(404, { code: "CONNECTION_NOT_FOUND", error: "Connection not found" });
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

  // Anything else is a gap in the mock, said loudly so a test does not pass on a silent 404.
  http.all("*", ({ request }) =>
    HttpResponse.json(
      { code: "mock_not_implemented", error: `${request.method} ${new URL(request.url).pathname}` },
      { status: 501 }
    )
  ),
];
