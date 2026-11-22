import type { Client } from "./client";
import {
  endSessionApiV1SupportSessionEndPost,
  getSessionApiV1SupportSessionGet,
  impersonateUserApiV1AdminUsersTargetUserIdImpersonatePost,
  verifyAccessCodeApiV1SupportAccessRequestsGrantIdVerifyPost,
} from "./generated/sdk.gen";
import type {
  AdminImpersonationResponse,
  SupportSessionOpenedResponse,
  SupportSessionResponse,
} from "./generated/types.gen";

// Staff calls whose answers carry a token. Only server code calls these: the token goes into an
// httpOnly cookie and never reaches the browser (C10).

export type { AdminImpersonationResponse, SupportSessionOpenedResponse, SupportSessionResponse };

/** `POST /admin/users/{target_user_id}/impersonate`, with the staff member's own token. */
export async function impersonateUser(
  client: Client,
  userId: string
): Promise<AdminImpersonationResponse> {
  const { data } = await impersonateUserApiV1AdminUsersTargetUserIdImpersonatePost({
    client,
    throwOnError: true,
    path: { target_user_id: userId },
  });
  return data;
}

/** `POST /support/access-requests/{grant_id}/verify`: the emailed code opens a support session. */
export async function verifySupportCode(
  client: Client,
  grantId: string,
  code: string
): Promise<SupportSessionOpenedResponse> {
  const { data } = await verifyAccessCodeApiV1SupportAccessRequestsGrantIdVerifyPost({
    client,
    throwOnError: true,
    path: { grant_id: grantId },
    body: { code },
  });
  return data;
}

/** `POST /support/session/end`, with the support session token. Calling it twice is safe. */
export async function endSupportSession(client: Client): Promise<void> {
  await endSessionApiV1SupportSessionEndPost({ client, throwOnError: true });
}

/** `GET /support/session`, with the support session token: the ticket and the time left. */
export async function getSupportSession(client: Client): Promise<SupportSessionResponse> {
  const { data } = await getSessionApiV1SupportSessionGet({ client, throwOnError: true });
  return data;
}
