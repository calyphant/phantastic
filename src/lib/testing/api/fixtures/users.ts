import type { UserResponse } from "#lib/api/generated/types.gen.ts";

/** A verified user who finished onboarding. Other users are this one with fields changed. */
export const signedInUser: UserResponse = {
  id: "11111111-1111-4111-8111-111111111111",
  email: "ada@example.com",
  full_name: "Ada Lovelace",
  avatar: null,
  avatar_url: null,
  created_at: "2026-01-02T09:00:00Z",
  is_superadmin: false,
  is_verified: true,
  onboarded: true,
  onboarded_at: "2026-01-02T09:05:00Z",
  onboarding_started_at: "2026-01-02T09:01:00Z",
  onboarding_completed_at: "2026-01-02T09:05:00Z",
  workspace_slots_total: 3,
};

/** Staff: reaches `/admin`. */
export const superadmin: UserResponse = {
  ...signedInUser,
  id: "22222222-2222-4222-8222-222222222222",
  email: "grace@example.com",
  full_name: "Grace Hopper",
  is_superadmin: true,
};

/** Signed in but never finished onboarding, so the account guard sends them to `/welcome`. */
export const onboardingIncomplete: UserResponse = {
  ...signedInUser,
  id: "33333333-3333-4333-8333-333333333333",
  email: "new@example.com",
  full_name: "New User",
  onboarded: false,
  onboarded_at: null,
  onboarding_completed_at: null,
};

/** Owns one workspace and has one slot in total, so no slot is left for a new workspace. */
export const slotless: UserResponse = {
  ...signedInUser,
  id: "44444444-4444-4444-8444-444444444444",
  email: "full@example.com",
  full_name: "Full Slots",
  workspace_slots_total: 1,
};
