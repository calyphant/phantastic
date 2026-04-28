// src/routes/(app)/+layout.server.ts
//
// Auth is handled entirely client-side via localStorage tokens (auth.svelte.ts).
// The (app)/+layout.svelte restores the session on mount and redirects to
// /login if the token is missing or expired.
//
// This file exists only so SvelteKit recognises the route group properly.
// If you later want SSR-gated auth, set an httpOnly cookie on login and
// read it here with redirect(302, `/login?redirect=...`).

import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = async () => {
	return {};
};
