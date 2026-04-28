// src/routes/(app)/+layout.server.ts
import { redirect } from '@sveltejs/kit';
import type { LayoutServerLoad } from './$types.js';

export const load: LayoutServerLoad = async ({ locals }) => {
  if (!locals.user || !locals.accessToken) {
    redirect(303, '/login');
  }

  return {
    session: {
      user: locals.user,
      accessToken: locals.accessToken,
      refreshToken: locals.refreshToken ?? null // <-- THIS is the critical line
    }
  };
};