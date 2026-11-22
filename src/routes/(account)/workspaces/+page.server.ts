import { ACCOUNT, listWorkspaces } from "#lib/api/index.ts";
import type { PageServerLoad } from "./$types";

/** Every workspace the person belongs to, read with the account token (teams.md). */
export const load: PageServerLoad = async ({ locals }) => ({
  workspaces: await listWorkspaces(locals.session.client(ACCOUNT)),
  loadedAt: Date.now(),
});
