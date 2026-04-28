import type { PageServerLoad, Actions } from './$types';
import { fail, redirect } from '@sveltejs/kit';
import * as teams from '$lib/api/teams';

/**
 * Onboarding guard: if the user already has workspaces, skip onboarding.
 */
export const load: PageServerLoad = async ({ parent }) => {
  const { workspaces, user } = await parent();

  if (Array.isArray(workspaces) && workspaces.length > 0) {
    redirect(303, '/workspaces');
  }

  return { user };
};

export const actions: Actions = {
  create: async ({ request, locals, fetch }) => {
    const formData = await request.formData();
    const name = (formData.get('name') as string)?.trim();

    if (!name) {
      return fail(400, { name, error: 'Workspace name is required.' });
    }

    const result = await teams.createWorkspace(
      { name },
      { token: locals.accessToken!, fetchImpl: fetch },
    );

    if (!result.ok) {
      return fail(result.error.status || 400, {
        name,
        error: result.error.error || 'Could not create workspace. Please try again.',
      });
    }

    redirect(303, `/${result.data.id}/overview`);
  },
};
