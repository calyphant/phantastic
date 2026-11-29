import { error } from "@sveltejs/kit";
import {
  getDisplayColumns,
  getPrimaryKey,
  getSensitiveColumns,
  getTableDetail,
  listEnums,
  queryRows,
  workspace,
  type EnumResponse,
  type TableRef,
} from "#lib/api/index.ts";
import { isIdentifier } from "#lib/domain/tables/identifier.ts";
import { stableSort } from "#lib/domain/tables/grid.ts";
import { away } from "#lib/server/guards.ts";
import { enumSchemas } from "#lib/features/tables/enum-schemas.ts";
import { PAGE_SIZE } from "#lib/features/tables/paging.ts";
import { notAsked, settle } from "#lib/features/workspace/settled.ts";
import type { PageServerLoad } from "./$types";

/**
 * One table's grid (Phase 4 task 22). Names the table routes refuse are a 404 before anything is
 * sent (D1). The key, the structure, the display and sensitive columns are read together; then
 * the enums the columns name and the first page, which needs the key for its order (D5). A table
 * that is gone goes back to the list with a notice; a database that is asleep (`503`) renders the
 * asleep state, not a 500.
 */
export const load: PageServerLoad = async ({ locals, params, cookies }) => {
  if (!isIdentifier(params.schema) || !isIdentifier(params.table)) error(404);
  const client = locals.session.client(workspace(params.workspaceId));
  const ref: TableRef = {
    connectionId: params.connectionId,
    schema: params.schema,
    table: params.table,
  };

  const [pk, detail, display, sensitive] = await Promise.all([
    settle(() => getPrimaryKey(client, ref)),
    settle(() => getTableDetail(client, ref.connectionId, ref.schema, ref.table)),
    settle(() => getDisplayColumns(client, ref.connectionId)),
    settle(() => getSensitiveColumns(client, ref.connectionId)),
  ]);

  if ((!detail.ok && detail.status === 404) || (!pk.ok && pk.status === 404)) {
    const list = `/w/${encodeURIComponent(params.workspaceId)}/c/${encodeURIComponent(params.connectionId)}/tables`;
    away(cookies, `${list}?schema=${encodeURIComponent(params.schema)}`, "table_not_found");
  }

  const [enums, firstPage] = await Promise.all([
    detail.ok
      ? Promise.all(
          enumSchemas(detail.data.columns ?? [], ref.schema).map((schema) =>
            settle(() => listEnums(client, ref.connectionId, schema))
          )
        )
      : Promise.resolve([]),
    pk.ok
      ? settle(() =>
          queryRows(
            client,
            ref,
            { sort: stableSort([], pk.data.pk_columns), limit: PAGE_SIZE, offset: 0 },
            { lockKeys: true }
          )
        )
      : Promise.resolve(notAsked<Awaited<ReturnType<typeof queryRows>>>()),
  ]);

  const enumList: EnumResponse[] = enums.flatMap((answer) => (answer.ok ? answer.data.enums : []));
  return {
    schema: ref.schema,
    table: ref.table,
    pk,
    detail,
    display,
    sensitive,
    // An enum list that failed leaves its columns' values unchecked; the editor says so (D24).
    enums: enumList,
    enumsComplete: enums.every((answer) => answer.ok),
    firstPage,
    loadedAt: Date.now(),
    // The table's name leads the document title (Phase 4 task 24).
    titleLead: ref.table,
  };
};
