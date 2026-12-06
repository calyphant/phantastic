import { error } from "@sveltejs/kit";
import { exportSchemaSql, workspace } from "#lib/api/index.ts";
import { isIdentifier } from "#lib/domain/tables/identifier.ts";
import { schemaPath } from "#lib/features/schema/paths.ts";
import { away, toLogin } from "#lib/server/guards.ts";
import type { RequestHandler } from "./$types";

// The whole schema as a `.sql` file (Phase 5 task 38, D24). As with a table's rows (Phase 4 D22),
// a link cannot send the workspace header the `/api/v1` proxy needs, and a `fetch` into a Blob
// would hold the whole schema in the page (C28): this route calls the export with the session's
// workspace token and passes the upstream body on as a stream, never reading it. Only a
// same-origin request is served, so a page on another site cannot make the browser download a
// schema with its cookies. A refused export goes back to the list with a notice.

export const GET: RequestHandler = async ({ locals, params, url, request, cookies }) => {
  // Browsers send `Sec-Fetch-Site` on every request; anything but our own page is refused.
  if (request.headers.get("sec-fetch-site") !== "same-origin") error(403);
  if (!isIdentifier(params.schema)) error(404);
  const list = schemaPath(params, params.schema);

  let upstream: Response;
  try {
    upstream = await exportSchemaSql(
      locals.session.client(workspace(params.workspaceId)),
      params.connectionId,
      params.schema,
      request.signal
    );
  } catch {
    away(cookies, list, "schema_export_failed");
  }
  if (!upstream.ok || !upstream.body) {
    // A refused export's body is not passed on: cancel it, so the Worker does not hold the
    // upstream response open until it is collected (C22).
    await upstream.body?.cancel().catch(() => {});
    if (upstream.status === 401) toLogin(new URL(list, url));
    away(cookies, list, "schema_export_failed");
  }

  const name = `${params.schema}.sql`;
  return new Response(upstream.body, {
    status: 200,
    headers: {
      "content-type": upstream.headers.get("content-type") ?? "application/sql; charset=utf-8",
      // The server's own name when it gives one; else the schema's, which is an identifier.
      "content-disposition":
        upstream.headers.get("content-disposition") ?? `attachment; filename="${name}"`,
      "cache-control": "no-store",
    },
  });
};
