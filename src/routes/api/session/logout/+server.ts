import { forbiddenOrigin, sameOrigin } from "#lib/server/http.ts";
import type { RequestHandler } from "./$types";

export const POST: RequestHandler = async ({ request, url, locals }) => {
  if (!sameOrigin(request, url)) return forbiddenOrigin();
  await locals.session.signOut();
  return new Response(null, { status: 204 });
};
