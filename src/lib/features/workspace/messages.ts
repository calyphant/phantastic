import { isApiError } from "#lib/api/index.ts";
import type { AreaMessages } from "#lib/features/errors/messages.ts";
import { errorText, presentError, type PresentOptions } from "#lib/features/errors/present.ts";
import { m } from "#paraglide/messages.js";

/**
 * The workspace area's coded answers: the coded 403s of teams.md, the CA bundle's 422 and the
 * support grant's 404 (support.md). An unmapped code falls back to the common message (F4).
 */
export const workspaceMessages: AreaMessages = {
  SUBDOMAIN_LOCKED: m.ws_error_subdomain_locked,
  CA_BUNDLE_INVALID_PEM: m.ws_error_ca_invalid,
  GRANT_NOT_FOUND: m.ws_error_grant_gone,
};

/**
 * Teams routes have no code for most answers: teams.md says to branch on the status and the
 * `detail` string, so the documented strings (and the prefixes it gives for the variable ones) are
 * matched here, and nowhere else. A string that is not listed is never shown as is.
 */
const SOLE_OWNER =
  "You are the only owner of this workspace and cannot leave. Transfer ownership to another member first, or delete the workspace.";

const EXACT: ReadonlyMap<string, () => string> = new Map([
  ["Invite has expired.", m.ws_error_invite_expired],
  ["This invite was sent to a different email address.", m.ws_error_invite_other_email],
  ["You are already a member of this workspace.", m.ws_error_already_member],
  ["Invite not found or already accepted.", m.ws_error_invite_gone],
  [SOLE_OWNER, m.ws_error_sole_owner],
  ["Target user must already be a workspace member.", m.ws_error_transfer_not_member],
  ["Workspace must be active before ownership can be transferred.", m.ws_error_transfer_inactive],
  ["Subdomains are available on Team tier and above.", m.ws_error_subdomain_tier],
  ["You cannot invite someone with a role equal to or higher than yours.", m.ws_error_role_peer],
  ["Cannot assign a role equal to or higher than your own.", m.ws_error_role_peer],
  ["Cannot manage a member with equal or higher role.", m.ws_error_role_peer],
  ["Cannot remove a member with equal or higher role.", m.ws_error_role_peer],
  ["Member not found.", m.ws_error_member_gone],
  ["You are not a member of this workspace.", m.ws_error_not_member],
  [
    "Workspace invites are temporarily unavailable. Please try again shortly.",
    m.ws_error_invites_unavailable,
  ],
  [
    "Interactive account access token required for invite acceptance.",
    m.ws_error_invite_account_token,
  ],
  ["Share link not found.", m.ws_error_share_link_gone],
]);

/** Variable strings teams.md names by their start. Invite and accept word the limit apart (D10). */
const MEMBER_LIMIT = "Workspace member limit reached";
const SUBDOMAIN_TAKEN = "Subdomain unavailable:";

/** Which route answered, where one string means different things on two routes. */
export type TeamsRoute = "invite" | "accept" | "other";

/** The documented teams `detail` string an error carries, or `null`. */
export const teamsDetail = (error: unknown): string | null =>
  isApiError(error) && typeof error.detail === "string" ? error.detail : null;

/** Whether an error is the member-limit refusal (coded or by its documented prefix). */
export function isMemberLimit(error: unknown): boolean {
  if (!isApiError(error)) return false;
  if (error.code === "ENTITLEMENT_EXCEEDED" && error.status === 403) return true;
  return teamsDetail(error)?.startsWith(MEMBER_LIMIT) ?? false;
}

/** Whether a leave refusal is the sole-owner `400` (D11), which links to transfer and delete. */
export const isSoleOwner = (error: unknown): boolean =>
  isApiError(error) && error.status === 400 && teamsDetail(error) === SOLE_OWNER;

/** The message for a documented teams `detail`, or `null` when it is not one. */
export function teamsDetailMessage(error: unknown, route: TeamsRoute = "other"): string | null {
  const detail = teamsDetail(error);
  if (detail === null) return null;
  if (detail.startsWith(MEMBER_LIMIT)) {
    return route === "accept" ? m.ws_error_member_limit_accept() : m.ws_error_member_limit();
  }
  if (detail.startsWith(SUBDOMAIN_TAKEN)) return m.ws_error_subdomain_taken();
  return EXACT.get(detail)?.() ?? null;
}

/**
 * One line for a failed workspace call: a documented teams `detail` first, then the coded
 * answers through `presentError`, so a raw server string never reaches the screen.
 */
export function workspaceErrorText(
  error: unknown,
  options: PresentOptions & { route?: TeamsRoute } = { operation: "mutation" }
): string {
  return (
    teamsDetailMessage(error, options.route) ??
    errorText(presentError(error, workspaceMessages, options))
  );
}
