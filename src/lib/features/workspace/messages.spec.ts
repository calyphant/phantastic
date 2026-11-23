import { describe, expect, it } from "vitest";
import { ApiError } from "#lib/api/index.ts";
import { m } from "#paraglide/messages.js";
import { isMemberLimit, isSoleOwner, teamsDetailMessage, workspaceErrorText } from "./messages.ts";

// Teams answers are worded from their status and documented `detail` (teams.md); coded answers
// through the area map; nothing raw ever reaches the screen (task 11).

const detail = (status: number, text: string, code = "unknown") =>
  new ApiError({ status, code, message: text, detail: text });
const coded = (status: number, code: string, raw = "raw server text") =>
  new ApiError({ status, code, message: raw, detail: { code, message: raw } });

describe("teams detail strings", () => {
  it.each([
    ["Invite has expired.", m.ws_error_invite_expired()],
    ["This invite was sent to a different email address.", m.ws_error_invite_other_email()],
    ["You are already a member of this workspace.", m.ws_error_already_member()],
    ["Invite not found or already accepted.", m.ws_error_invite_gone()],
    ["Target user must already be a workspace member.", m.ws_error_transfer_not_member()],
    [
      "Workspace must be active before ownership can be transferred.",
      m.ws_error_transfer_inactive(),
    ],
    ["Subdomain unavailable: duplicate key", m.ws_error_subdomain_taken()],
    ["Subdomains are available on Team tier and above.", m.ws_error_subdomain_tier()],
  ])("%s", (text, expected) => {
    expect(teamsDetailMessage(detail(400, text))).toBe(expected);
  });

  it("words the member limit by route (D10)", () => {
    const limit = detail(400, "Workspace member limit reached (5/5).");
    expect(teamsDetailMessage(limit, "accept")).toBe(m.ws_error_member_limit_accept());
    expect(teamsDetailMessage(limit, "invite")).toBe(m.ws_error_member_limit());
    expect(isMemberLimit(limit)).toBe(true);
    expect(isMemberLimit(coded(403, "ENTITLEMENT_EXCEEDED"))).toBe(true);
    expect(isMemberLimit(coded(403, "INSUFFICIENT_ROLE"))).toBe(false);
  });

  it("recognises the sole-owner leave refusal", () => {
    const sole = detail(
      400,
      "You are the only owner of this workspace and cannot leave. Transfer ownership to another member first, or delete the workspace."
    );
    expect(isSoleOwner(sole)).toBe(true);
    expect(workspaceErrorText(sole)).toBe(m.ws_error_sole_owner());
    expect(isSoleOwner(detail(400, "Invite has expired."))).toBe(false);
  });

  it("returns null for a string it does not know", () => {
    expect(teamsDetailMessage(detail(400, "Something new"))).toBeNull();
  });
});

describe("workspaceErrorText", () => {
  it.each([
    ["SUBDOMAIN_LOCKED", 403, m.ws_error_subdomain_locked()],
    ["CA_BUNDLE_INVALID_PEM", 422, m.ws_error_ca_invalid()],
    ["GRANT_NOT_FOUND", 404, m.ws_error_grant_gone()],
  ] as const)("%s", (code, status, expected) => {
    expect(workspaceErrorText(coded(status, code))).toBe(expected);
  });

  it("never shows an unknown code's raw text", () => {
    const text = workspaceErrorText(coded(400, "BRAND_NEW_CODE", "secret internals"));
    expect(text).not.toContain("secret internals");
    expect(text).toBe(m.error_failed());
  });

  it("never shows an unknown detail string", () => {
    const text = workspaceErrorText(detail(409, "internal constraint uq_x violated"));
    expect(text).not.toContain("uq_x");
  });
});
