import { ACCOUNT, getPreferences } from "#lib/api/index.ts";
import type { PageServerLoad } from "./$types";

export const load: PageServerLoad = async ({ locals }) => ({
  preferences: await getPreferences(locals.session.client(ACCOUNT)),
  loadedAt: Date.now(),
});
