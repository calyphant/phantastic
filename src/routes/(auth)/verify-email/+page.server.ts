import type { PageServerLoad, Actions } from './$types';
import { fail, redirect } from '@sveltejs/kit';
import { dev } from '$app/environment';
import * as auth from '$lib/api/auth';

const COOKIE_OPTS = {
  path: '/',
  httpOnly: true,
  secure: !dev,
  sameSite: 'lax' as const,
};

/**
 * On page load, check for a `token` query parameter.
 * If present, attempt to verify the email immediately.
 */
export const load: PageServerLoad = async ({ url, cookies, fetch }) => {
  const token = url.searchParams.get('token');
  const resendEmail = url.searchParams.get('resend');

  if (!token) {
    return { status: resendEmail ? 'resend' : 'waiting', email: resendEmail ?? null };
  }

  const result = await auth.verifyEmail({ token }, { fetchImpl: fetch });

  if (!result.ok) {
    return {
      status: 'error' as const,
      error: result.error.error || 'Verification failed. The link may have expired.',
      email: null,
    };
  }

  // Verification successful — set session cookies and redirect
  cookies.set('caly_access', result.data.access_token, {
    ...COOKIE_OPTS,
    maxAge: 60 * 60,
  });

  cookies.set('caly_refresh', result.data.refresh_token, {
    ...COOKIE_OPTS,
    maxAge: 30 * 24 * 60 * 60,
  });

  redirect(303, '/workspaces');
};

export const actions: Actions = {
  resend: async ({ request, fetch }) => {
    const formData = await request.formData();
    const email = (formData.get('email') as string)?.trim();

    if (!email) {
      return fail(400, { error: 'Please enter your email address.' });
    }

    const result = await auth.resendVerification({ email }, { fetchImpl: fetch });

    if (!result.ok) {
      return fail(result.error.status || 400, {
        error: result.error.error || 'Could not resend. Please try again later.',
      });
    }

    return { resent: true };
  },
};
