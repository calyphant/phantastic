import { z } from "zod";
import type { Client } from "./client";
import { ApiError } from "./errors";
import { redeemPublicShareLinkApiV1TeamsShareLinksTokenRedeemPost } from "./generated/sdk.gen";

// The schema leaves this response untyped, so the fields we rely on are checked here, at the wire
// boundary, against `teams.md` (C2). Everything else in the body is ignored.
const Redeemed = z.object({
  workspace_id: z.uuid(),
  guest_session_token: z.string().min(1),
  expires_at: z.string().nullish(),
  redemption: z.object({ expires_at: z.string().nullish() }).nullish(),
});

/** A redeemed share link. `guestSessionToken` is a bearer secret: it stays on the server (C8). */
export interface ShareRedemption {
  workspaceId: string;
  guestSessionToken: string;
  /** When the guest session ends, or `null` when the link has no expiry. */
  expiresAt: string | null;
}

/**
 * `POST /teams/share-links/{token}/redeem`: turn a public share link into a viewer-only guest
 * session for one workspace. Pass the earlier `guestSessionToken` to resume that session instead
 * of consuming another use, and the same `idempotencyKey` when retrying one attempt.
 */
export async function redeemShareLink(
  client: Client,
  token: string,
  options: { guestSessionToken?: string; idempotencyKey: string }
): Promise<ShareRedemption> {
  const { data } = await redeemPublicShareLinkApiV1TeamsShareLinksTokenRedeemPost({
    client,
    throwOnError: true,
    path: { token },
    headers: { "Idempotency-Key": options.idempotencyKey },
    body: options.guestSessionToken ? { guest_session_token: options.guestSessionToken } : null,
  });
  const parsed = Redeemed.safeParse(data);
  if (!parsed.success) {
    throw new ApiError({
      status: 502,
      code: "invalid_response",
      message: "Unexpected share link response",
    });
  }
  return {
    workspaceId: parsed.data.workspace_id,
    guestSessionToken: parsed.data.guest_session_token,
    expiresAt: parsed.data.redemption?.expires_at ?? parsed.data.expires_at ?? null,
  };
}
