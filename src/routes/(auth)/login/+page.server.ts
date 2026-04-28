// src/routes/(auth)/login/+page.server.ts
import { fail, redirect } from '@sveltejs/kit';
import { auth } from '$lib/api/index.js';
import type { Actions } from './$types.js';

export const actions: Actions = {
  default: async ({ request, cookies }) => {
    const data = await request.formData();
    const email = data.get('email')?.toString();
    const password = data.get('password')?.toString();

    if (!email || !password) {
      return fail(400, { 
        email, 
        missing: true, 
        message: 'Email and password are required.' 
      });
    }

    const result = await auth.login({ email, password });

    // FIX: Traverse into result.error to access the status and message
    if (!result.ok) {
      return fail(result.error.status || 401, {
        email,
        error: true,
        message: result.error.error || 'Invalid credentials or network failure.'
      });
    }

    cookies.set('caly_access', result.data.access_token, {
      path: '/',
      httpOnly: true,
      secure: import.meta.env.PROD,
      sameSite: 'lax',
      maxAge: 60 * 15 
    });

    cookies.set('caly_refresh', result.data.refresh_token, {
      path: '/',
      httpOnly: true,
      secure: import.meta.env.PROD,
      sameSite: 'lax',
      maxAge: 60 * 60 * 24 * 7 
    });

    redirect(303, '/workspaces');
  }
};