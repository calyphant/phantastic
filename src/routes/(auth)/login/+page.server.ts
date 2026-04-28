import type { Actions } from './$types';
import { fail, redirect } from '@sveltejs/kit';
import { dev } from '$app/environment';
import * as auth from '$lib/api/auth';

const COOKIE_OPTS = {
  path: '/',
  httpOnly: true,
  secure: !dev,
  sameSite: 'lax' as const,
};

export const actions: Actions = {
  default: async ({ request, cookies, fetch }) => {
    const formData = await request.formData();
    const email = (formData.get('email') as string)?.trim();
    const password = formData.get('password') as string;

    if (!email || !password) {
      return fail(400, { email, error: 'Email and password are required.', needsVerification: false });
    }

    const result = await auth.login({ email, password }, { fetchImpl: fetch });

    if (!result.ok) {
      const err = result.error;

      // Unverified account — tell the user to check their email
      if (err.status === 403 && err.error?.includes('verified')) {
        return fail(403, {
          email,
          error: 'Your email hasn\'t been verified yet. Check your inbox for the verification link.',
          needsVerification: true,
        });
      }

      return fail(err.status || 400, {
        email,
        error: err.error || 'Invalid email or password.',
        needsVerification: false,
      });
    }

    cookies.set('caly_access', result.data.access_token, {
      ...COOKIE_OPTS,
      maxAge: 60 * 60, // 1 hour
    });

    cookies.set('caly_refresh', result.data.refresh_token, {
      ...COOKIE_OPTS,
      maxAge: 30 * 24 * 60 * 60, // 30 days
    });

    redirect(303, '/workspaces');
  },
};
