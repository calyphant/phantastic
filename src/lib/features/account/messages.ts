import type { AreaMessages } from "#lib/features/errors/messages.ts";
import { m } from "#paraglide/messages.js";

/**
 * The account and user routes' coded answers (users.md, teams.md "Coded 403s"). Most user routes
 * answer with a bare `detail` string and no code; those are worded by status in `present.ts`, and
 * the ones a page must branch on are read with `detailIs` below.
 */
export const accountMessages: AreaMessages = {
  ONBOARDING_INCOMPLETE: m.account_error_onboarding_incomplete,
  ENTITLEMENT_EXCEEDED: m.account_error_no_slot,
  ACCOUNT_TOKEN_REQUIRED: m.account_error_account_token,
  SHARE_GUEST_FORBIDDEN: m.account_error_guest,
  IDEMPOTENCY_KEY_REUSED: m.account_error_key_reused,
};

/** The bare `detail` strings the docs list, which the console branches on (auth.md, users.md). */
export const DETAIL = {
  wrongCurrentPassword: "Invalid current password.",
  samePassword: "New password must be different from the current password.",
  userGone: "User not found or inactive.",
} as const;

/** Whether an error's `detail` is exactly one of the documented strings. */
export const detailIs = (detail: unknown, expected: string): boolean => detail === expected;
