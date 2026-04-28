import type { Actions } from './$types';
import { fail } from '@sveltejs/kit';
import * as auth from '$lib/api/auth';

export const actions: Actions = {
  default: async ({ request, fetch }) => {
    const formData = await request.formData();
    const email = (formData.get('email') as string)?.trim();
    const password = formData.get('password') as string;
    const confirmPassword = formData.get('confirm_password') as string;
    const fullName = (formData.get('full_name') as string)?.trim() || undefined;

    if (!email || !password) {
      return fail(400, { email, full_name: fullName, error: 'Email and password are required.' });
    }

    if (password.length < 8) {
      return fail(400, { email, full_name: fullName, error: 'Password must be at least 8 characters.' });
    }

    if (password !== confirmPassword) {
      return fail(400, { email, full_name: fullName, error: 'Passwords don\'t match.' });
    }

    const result = await auth.register(
      { email, password, full_name: fullName },
      { fetchImpl: fetch },
    );

    if (!result.ok) {
      return fail(result.error.status || 400, {
        email,
        full_name: fullName,
        error: result.error.error || 'Registration failed. Please try again.',
      });
    }

    // Registration succeeds → user must verify email before logging in.
    // We return success state so the page can show the "check your email" message.
    return { success: true, email };
  },
};
