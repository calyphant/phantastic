import { redirect } from "@sveltejs/kit";
import { getDefaultSchema, listSchemas, workspace } from "#lib/api/index.ts";
import { schemaPath } from "#lib/features/schema/paths.ts";
import { chooseSchema } from "#lib/features/tables/schema-choice.ts";
import { settle } from "#lib/features/workspace/settled.ts";
import { localizeHref } from "#paraglide/runtime.js";
import type { PageServerLoad } from "./$types";

/**
 * `/schema` opens one schema (Phase 5 task 18, D1): the workspace default when it is listed, else
 * `public`, else the first listed (Phase 4 D2). `?view=` is kept so a link to a view survives.
 * When the schemas cannot be read, `public` is opened and its page shows why.
 */
export const load: PageServerLoad = async ({ locals, params, url }) => {
  const client = locals.session.client(workspace(params.workspaceId));
  const [schemas, defaults] = await Promise.all([
    settle(() => listSchemas(client, params.connectionId)),
    settle(() => getDefaultSchema(client, params.workspaceId)),
  ]);
  const chosen = schemas.ok
    ? chooseSchema(null, schemas.data.schemas, defaults.ok ? defaults.data.default_schema : null, {
        requireIdentifier: false,
      })
    : "public";
  const view = url.searchParams.get("view");
  const query = view ? `?view=${encodeURIComponent(view)}` : "";
  redirect(307, localizeHref(`${schemaPath(params, chosen ?? "public")}${query}`));
};
