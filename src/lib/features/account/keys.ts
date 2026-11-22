import { ACCOUNT } from "#lib/api/index.ts";
import { scopedKey } from "#lib/features/query/keys.ts";

// The person's own data, always on the account scope: an account route refuses a workspace token,
// so none of these may ever be keyed or fetched under a workspace (F3).
export const accountKeys = {
  me: () => scopedKey(ACCOUNT, "account", "me"),
  onboarding: () => scopedKey(ACCOUNT, "account", "onboarding"),
  preferences: () => scopedKey(ACCOUNT, "account", "preferences"),
  avatarOptions: () => scopedKey(ACCOUNT, "account", "avatar-options"),
  apiKeys: () => scopedKey(ACCOUNT, "account", "api-keys"),
};
