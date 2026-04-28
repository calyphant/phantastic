import type { LayoutServerLoad } from './$types';
import { redirect } from '@sveltejs/kit';

/**
 * Auth layout guard: if the user already has a valid session,
 * they have no business on login/register/etc. Send them to /workspaces.
 */
export const load: LayoutServerLoad = async ({ locals }) => {
  if (locals.user) {
    redirect(303, '/workspaces');
  }
};
