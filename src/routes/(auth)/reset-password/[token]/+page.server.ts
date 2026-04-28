import type { Actions } from './$types';
import { fail, redirect } from '@sveltejs/kit';
import * as auth from '$lib/api/auth';

export const actions: Actions = {
  default: async ({ request, params, fetch }) => {
    const formData = await request.formData();
    const password = formData.get('password') as string;
    const confirmPassword = formData.get('confirm_password') as string;

    if (!password || password.length < 8) {
      return fail(400, { error: 'Password must be at least 8 characters.' });
    }

    if (password !== confirmPassword) {
      return fail(400, { error: 'Passwords don\'t match.' });
    }

    const result = await auth.resetPassword(
      { token: params.token, new_password: password },
      { fetchImpl: fetch },
    );

    if (!result.ok) {
      return fail(result.error.status || 400, {
        error: result.error.error || 'Reset failed. The link may have expired.',
      });
    }

    // Password reset successful — redirect to login with success indicator
    redirect(303, '/login?reset=success');
  },
};
