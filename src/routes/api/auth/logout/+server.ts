import type { RequestHandler } from './$types';
import { redirect } from '@sveltejs/kit';

/**
 * Logout endpoint — clears session cookies and redirects to the landing page.
 * Always a GET so it works as a simple link: <a href="/api/auth/logout">
 */
export const GET: RequestHandler = async ({ cookies }) => {
  cookies.delete('caly_access', { path: '/' });
  cookies.delete('caly_refresh', { path: '/' });
  redirect(303, '/');
};
