import type { RequestHandler } from './$types';
import { redirect } from '@sveltejs/kit';

/**
 * OAuth callback handler.
 * The backend redirects here after the provider flow with tokens in query params.
 * This endpoint extracts tokens, sets cookies, and redirects to /workspaces.
 *
 * URL pattern: /callback/[provider]?access_token=...&refresh_token=...
 */
export const GET: RequestHandler = async ({ url, cookies, params }) => {
  const provider = params.provider; // e.g. 'google', 'github'
  const accessToken = url.searchParams.get('access_token');
  const refreshToken = url.searchParams.get('refresh_token');
  const error = url.searchParams.get('error');

  if (error || !accessToken || !refreshToken) {
    const message = error || `Authentication with ${provider} failed`;
    redirect(303, `/login?error=${encodeURIComponent(message)}`);
  }

  const secure = url.protocol === 'https:';

  cookies.set('caly_access', accessToken, {
    path: '/',
    httpOnly: true,
    secure,
    sameSite: 'lax',
    maxAge: 60 * 60,
  });

  cookies.set('caly_refresh', refreshToken, {
    path: '/',
    httpOnly: true,
    secure,
    sameSite: 'lax',
    maxAge: 30 * 24 * 60 * 60,
  });

  redirect(303, '/workspaces');
};
