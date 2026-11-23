import { ACCOUNT } from "#lib/api/index.ts";
import { scopedKey } from "#lib/features/query/keys.ts";

// The workspace list and the slot balance are account-level reads (teams.md, billing.md).
export const workspacesKeys = {
  list: () => scopedKey(ACCOUNT, "workspace", "list"),
  slots: () => scopedKey(ACCOUNT, "billing", "workspace-slots"),
};
