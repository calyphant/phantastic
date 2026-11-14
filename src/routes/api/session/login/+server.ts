import { z } from "zod";
import { apiBase, createApiClient, login } from "#lib/api/index.ts";
import { apiErrorResponse, badRequest, forbiddenOrigin, sameOrigin } from "#lib/server/http.ts";
import type { RequestHandler } from "./$types";

const Body = z.object({ email: z.string().min(1), password: z.string().min(1) });

export const POST: RequestHandler = async ({ request, url, fetch, locals }) => {
  if (!sameOrigin(request, url)) return forbiddenOrigin();
  const body = Body.safeParse(await request.json().catch(() => null));
  if (!body.success) return badRequest("invalid_request", "Email and password are required");
  try {
    const tokens = await login(createApiClient({ baseUrl: apiBase(), fetch }), body.data);
    locals.session.storeLogin(tokens);
    return new Response(null, { status: 204 });
  } catch (error) {
    return apiErrorResponse(error);
  }
};
