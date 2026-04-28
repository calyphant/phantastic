import type { PageServerLoad, Actions } from './$types';
import { fail, redirect } from '@sveltejs/kit';
import { dev } from '$app/environment';
import * as teams from '$lib/api/teams';

const COOKIE_OPTS = {
  path: '/',
  httpOnly: true,
  secure: !dev,
  sameSite: 'lax' as const,
};

/**
 * Load invite details for display.
 * The invite token is in the URL path: /invite/[token]
 */
export const load: PageServerLoad = async ({ params }) => {
  return { inviteToken: params.token };
};

export const actions: Actions = {
  accept: async ({ params, cookies, fetch }) => {
    // If the user is already logged in, use their existing token.
    const token = cookies.get('caly_access') ?? undefined;

    const result = await teams.acceptInvite(params.token, {
      token,
      fetchImpl: fetch,
    });

    if (!result.ok) {
      const err = result.error;

      // If unauthenticated, redirect to register with invite context
      if (err.code === 'UNAUTHENTICATED' || err.status === 401) {
        redirect(303, `/register?invite=${params.token}`);
      }

      return fail(err.status || 400, {
        error: err.error || 'Could not accept the invitation. It may have expired.',
      });
    }

    // The backend may issue new tokens scoped to the joined workspace.
    // If so, update the session cookies.
    const data = result.data as typeof result.data & {
      access_token?: string;
      refresh_token?: string;
    };

    if (data.access_token) {
      cookies.set('caly_access', data.access_token, { ...COOKIE_OPTS, maxAge: 60 * 60 });
    }
    if (data.refresh_token) {
      cookies.set('caly_refresh', data.refresh_token, { ...COOKIE_OPTS, maxAge: 30 * 24 * 60 * 60 });
    }

    // Redirect to the joined workspace
    redirect(303, `/${result.data.workspace_id}/overview`);
  },
};
