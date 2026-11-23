import { redirect } from "@sveltejs/kit";
import { ACCOUNT, getOnboarding, listWorkspaces } from "#lib/api/index.ts";
import { pageExists } from "#lib/features/shell/routes.ts";
import { localizeHref } from "#paraglide/runtime.js";
import type { PageServerLoad } from "./$types";

/**
 * The first run (account.md, "First run"). The account guard lets an unfinished person through to
 * here; a finished one has nothing to do here and goes to their workspaces.
 */
export const load: PageServerLoad = async ({ locals }) => {
  const client = locals.session.client(ACCOUNT);
  const onboarding = await getOnboarding(client);
  if (onboarding.completed_at) redirect(303, localizeHref("/workspaces"));
  // The connection step links into a workspace's new-connection form once that page exists (D6);
  // until then the list is not read for it.
  const firstWorkspace = pageExists("/w/[workspaceId]/connections/new")
    ? ((await listWorkspaces(client))[0]?.id ?? null)
    : null;
  return { onboarding, firstWorkspace, loadedAt: Date.now() };
};
