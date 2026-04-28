import type { Actions } from './$types';
import { fail } from '@sveltejs/kit';
import * as auth from '$lib/api/auth';

export const actions: Actions = {
  default: async ({ request, fetch }) => {
    const formData = await request.formData();
    const email = (formData.get('email') as string)?.trim();

    if (!email) {
      return fail(400, { error: 'Please enter your email address.' });
    }

    // The API always returns 204 regardless of whether the email exists.
    // This prevents user enumeration — we always show the same success message.
    await auth.forgotPassword({ email }, { fetchImpl: fetch });

    return { success: true, email };
  },
};
