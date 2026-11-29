import { error } from "@sveltejs/kit";
import { exportTable, workspace, type ExportWindow, type TableRef } from "#lib/api/index.ts";
import { isIdentifier } from "#lib/domain/tables/identifier.ts";
import { away, toLogin } from "#lib/server/guards.ts";
import type { RequestHandler } from "./$types";

// One window of a table as a file (Phase 4 task 58, D22). A link cannot send the workspace header
// the `/api/v1` proxy needs, and a `fetch` into a Blob would hold the whole export in the page
// (C28), so this route calls the export with the session's workspace token and passes the
// upstream body on as a stream, never reading it. Only a same-origin request is served: a page on
// another site cannot make the browser download a table with its cookies. A refused export goes
// back to the grid with a notice; nothing here retries.

/** The largest window the route passes on; the plan's `export_max_rows` is lower still. */
const MAX_LIMIT = 10_000_000;
const MAX_OFFSET = 2_147_483_647;

/** A whole number in `[min, max]`, from a query value, or `null`. */
function wholeNumber(text: string | null, min: number, max: number): number | null {
  if (text === null || !/^\d{1,10}$/.test(text)) return null;
  const value = Number(text);
  return value >= min && value <= max ? value : null;
}

export const GET: RequestHandler = async ({ locals, params, url, request, cookies }) => {
  // Browsers send `Sec-Fetch-Site` on every request; anything but our own page is refused.
  if (request.headers.get("sec-fetch-site") !== "same-origin") error(403);
  if (!isIdentifier(params.schema) || !isIdentifier(params.table)) error(404);
  const offset = wholeNumber(url.searchParams.get("offset") ?? "0", 0, MAX_OFFSET);
  const limit = wholeNumber(url.searchParams.get("limit"), 1, MAX_LIMIT);
  if (offset === null || limit === null) error(400);

  const ref: TableRef = {
    connectionId: params.connectionId,
    schema: params.schema,
    table: params.table,
  };
  const window: ExportWindow = { offset, limit };
  const grid = `/w/${encodeURIComponent(params.workspaceId)}/c/${encodeURIComponent(
    params.connectionId
  )}/tables/${encodeURIComponent(params.schema)}/${encodeURIComponent(params.table)}`;

  let upstream: Response;
  try {
    upstream = await exportTable(
      locals.session.client(workspace(params.workspaceId)),
      ref,
      params.format,
      window,
      request.signal
    );
  } catch {
    away(cookies, grid, "export_failed");
  }
  if (!upstream.ok || !upstream.body) {
    // A refused export's body is not passed on: cancel it, so the Worker does not hold the
    // upstream response open until it is collected (C22).
    await upstream.body?.cancel().catch(() => {});
    if (upstream.status === 401) toLogin(new URL(grid, url));
    if (upstream.status === 429) away(cookies, grid, "export_rate_limited");
    away(cookies, grid, "export_failed");
  }

  // One window of a larger table is named by its rows, 1-based as the menu shows them. The menu
  // knows the table's count, so it says where the last window ends (`to`); the window's own
  // bound is used when it does not, or says something outside the window.
  const whole = url.searchParams.get("whole") === "1";
  const to = wholeNumber(url.searchParams.get("to"), offset + 1, offset + limit) ?? offset + limit;
  const name = whole
    ? `${params.table}.${params.format}`
    : `${params.table}_${offset + 1}-${to}.${params.format}`;
  return new Response(upstream.body, {
    status: 200,
    headers: {
      "content-type":
        upstream.headers.get("content-type") ??
        (params.format === "csv" ? "text/csv; charset=utf-8" : "application/json"),
      // The plain name keeps to safe characters; `filename*` carries the table's own spelling.
      "content-disposition": `attachment; filename="${name.replace(/[^\w.-]/g, "_")}"; filename*=UTF-8''${encodeURIComponent(name)}`,
      "cache-control": "no-store",
    },
  });
};
