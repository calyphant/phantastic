import { ACCOUNT, listMyApiKeys, listWorkspaces } from "#lib/api/index.ts";
import type { PageServerLoad } from "./$types";

/** The keys, and the workspace list to name each key's workspace (the key carries only its id). */
export const load: PageServerLoad = async ({ locals }) => {
  const client = locals.session.client(ACCOUNT);
  const [keys, workspaces] = await Promise.all([listMyApiKeys(client), listWorkspaces(client)]);
  return { keys, workspaces, loadedAt: Date.now() };
};
