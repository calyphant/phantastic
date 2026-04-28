import type { LayoutServerLoad } from './$types';
import { redirect } from '@sveltejs/kit';
import * as teams from '$lib/api/teams';

/**
 * App layout guard: requires an active session.
 * Fetches the user's workspace list for the global nav.
 */
export const load: LayoutServerLoad = async ({ locals, fetch }) => {
  if (!locals.user) {
    redirect(303, '/login');
  }

  const workspacesResult = await teams.listWorkspaces({
    token: locals.accessToken!,
    fetchImpl: fetch,
  });

  return {
    user: locals.user,
    accessToken: locals.accessToken!,
    refreshToken: locals.refreshToken!,
    workspaces: workspacesResult.ok ? workspacesResult.data : [],
  };
};
