import { redirect } from "@sveltejs/kit";
import { getDefaultSchema, listSchemas, listTables, workspace } from "#lib/api/index.ts";
import { chooseSchema } from "#lib/features/tables/schema-choice.ts";
import { notAsked, settle } from "#lib/features/workspace/settled.ts";
import { localizeHref } from "#paraglide/runtime.js";
import type { PageServerLoad } from "./$types";

/**
 * The Tables list (Phase 4 task 18). The schema shown is chosen from what the connection lists and
 * the workspace default (D2); a `?schema=` that cannot be shown is replaced in the URL, not an
 * error. Each read settles on its own, so a database that is asleep (`503`) renders the asleep
 * state with Wake up instead of a 500.
 */
export const load: PageServerLoad = async ({ locals, params, url }) => {
  const client = locals.session.client(workspace(params.workspaceId));
  const [schemas, defaults] = await Promise.all([
    settle(() => listSchemas(client, params.connectionId)),
    settle(() => getDefaultSchema(client, params.workspaceId)),
  ]);
  const listed = schemas.ok ? schemas.data.schemas : [];
  const requested = url.searchParams.get("schema");
  const schema = schemas.ok
    ? chooseSchema(requested, listed, defaults.ok ? defaults.data.default_schema : null)
    : requested;

  if (schemas.ok && requested !== null && schema !== requested) {
    const path = `/w/${encodeURIComponent(params.workspaceId)}/c/${encodeURIComponent(params.connectionId)}/tables`;
    const query = schema ? `?schema=${encodeURIComponent(schema)}` : "";
    redirect(307, localizeHref(`${path}${query}`));
  }

  const tables =
    schemas.ok && schema
      ? await settle(() => listTables(client, params.connectionId, schema))
      : notAsked<Awaited<ReturnType<typeof listTables>>>();
  return { schemas, schema, tables, tablesLoadedAt: Date.now() };
};
