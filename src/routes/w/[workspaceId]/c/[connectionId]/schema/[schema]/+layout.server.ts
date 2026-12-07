import { redirect } from "@sveltejs/kit";
import { getDefaultSchema, listSchemas, workspace } from "#lib/api/index.ts";
import { schemaPath } from "#lib/features/schema/paths.ts";
import { chooseSchema } from "#lib/features/tables/schema-choice.ts";
import { settle } from "#lib/features/workspace/settled.ts";
import { localizeHref } from "#paraglide/runtime.js";
import type { LayoutServerLoad } from "./$types";

/**
 * One schema's section (Phase 5 task 19). The schema must be one the connection lists; any other
 * name is replaced by the chosen one in the URL, not shown as an error. Any name Postgres allows
 * is accepted (D2). When the list cannot be read (an asleep database answers `503`), the page
 * renders and says so instead of redirecting.
 */
export const load: LayoutServerLoad = async ({ locals, params, url }) => {
  const client = locals.session.client(workspace(params.workspaceId));
  const schemas = await settle(() => listSchemas(client, params.connectionId));
  if (schemas.ok && !schemas.data.schemas.includes(params.schema)) {
    const defaults = await settle(() => getDefaultSchema(client, params.workspaceId));
    const chosen = chooseSchema(
      null,
      schemas.data.schemas,
      defaults.ok ? defaults.data.default_schema : null,
      { requireIdentifier: false }
    );
    if (chosen !== null) {
      redirect(307, localizeHref(`${schemaPath(params, chosen)}${url.search}`));
    }
  }
  return { schemas, schema: params.schema };
};
