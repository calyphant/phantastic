import type { HttpHandler } from "msw";
import {
  constraintsOf,
  exportOf,
  governancePolicy,
  projectedTableOf,
  referencingOf,
} from "./fixtures/schema.ts";
import { sensitiveColumns, tableDetails } from "./fixtures/tables.ts";
import { handle, op } from "./handlers.ts";

/**
 * The reads one table's structure tabs make on arrival (every tab mounts with the page), answered
 * from the fixtures as the e2e mock answers them: the detail, masked columns, installed
 * extensions, the connection's review policy, constraints, the keys pointing in, the DDL, and the
 * table live against projected.
 * `onDetail` counts the detail reads, for a spec that checks the panel and the page share one.
 */
export function structureReads(options: { onDetail?: () => void } = {}): HttpHandler[] {
  const detailOf = (table: unknown) => tableDetails[String(table)];
  return [
    handle(op.getTableApiV1SchemaConnectionIdTablesTableNameGet, (info) => {
      options.onDetail?.();
      return detailOf(info.params.table_name);
    }),
    handle(
      op.getSensitiveColumnsEndpointApiV1TablesConnectionIdSensitiveColumnsGet,
      () => sensitiveColumns
    ),
    handle(op.listAllExtensionsApiV1ExtensionsConnectionIdGet, () => ({
      extensions: [],
      installed_count: 0,
      total_available: 0,
    })),
    handle(
      op.getMigrationGovernancePolicyApiV1MigrationsConnectionIdGovernancePolicyGet,
      (info) => ({
        policy: null,
        effective_policy: governancePolicy,
        requested_scope: {
          scope_kind: "connection" as const,
          connection_id: String(info.params.connection_id),
          workspace_id: governancePolicy.workspace_id,
        },
      })
    ),
    handle(op.listConstraintsApiV1SchemaConnectionIdConstraintsGet, ({ request }) => ({
      constraints: constraintsOf(detailOf(new URL(request.url).searchParams.get("table_name"))),
    })),
    handle(
      op.listReferencingForeignKeysApiV1SchemaConnectionIdTablesTableNameReferencingForeignKeysGet,
      (info) => {
        const incoming = referencingOf(detailOf(info.params.table_name));
        return { referencing_foreign_keys: incoming, total: incoming.length };
      }
    ),
    handle(op.exportTableStructureApiV1SchemaConnectionIdTablesTableNameExportGet, (info) =>
      exportOf(detailOf(info.params.table_name))
    ),
    handle(op.getProjectedTableApiV1SchemaConnectionIdTablesTableNameProjectedGet, (info) =>
      projectedTableOf(detailOf(info.params.table_name))
    ),
  ];
}
