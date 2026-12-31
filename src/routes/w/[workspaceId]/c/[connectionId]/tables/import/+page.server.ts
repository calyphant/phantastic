import { error } from "@sveltejs/kit";
import {
  getGovernancePolicy,
  getSchemaEpochs,
  getTableDetail,
  listSchemas,
  listTables,
  workspace,
} from "#lib/api/index.ts";
import { can, connectionAccess } from "#lib/domain/access/can.ts";
import { settle } from "#lib/features/workspace/settled.ts";
import type { PageServerLoad } from "./$types";

export const load: PageServerLoad = async ({ locals, params, url, parent }) => {
  const { role, access, connection } = await parent();
  if (
    !can("import.run", {
      role,
      guest: access === "guest",
      connection: connectionAccess(connection),
    }).allowed
  ) {
    error(403);
  }
  const client = locals.session.client(workspace(params.workspaceId));
  const initialSchema = url.searchParams.get("schema") ?? "public";
  const initialTable = url.searchParams.get("table") ?? "";

  const [schemasRes, tablesRes, detailRes, policyRes, epochsRes] = await Promise.all([
    settle(() => listSchemas(client, params.connectionId)),
    settle(() => listTables(client, params.connectionId, initialSchema)),
    initialTable
      ? settle(() => getTableDetail(client, params.connectionId, initialSchema, initialTable))
      : Promise.resolve(null),
    settle(() => getGovernancePolicy(client, params.connectionId)),
    settle(() => getSchemaEpochs(client, params.connectionId, initialSchema)),
  ]);

  return {
    schemas: schemasRes.ok ? schemasRes.data.schemas : ["public"],
    initialSchema,
    initialTable,
    initialTables: tablesRes.ok ? tablesRes.data.tables.map((t) => t.table_name) : [],
    initialDetail: detailRes?.ok ? detailRes.data : null,
    initialSchemaEpoch: epochsRes.ok ? (epochsRes.data.schema_epoch ?? null) : null,
    policy: policyRes.ok ? (policyRes.data.effective_policy ?? policyRes.data.policy) : null,
  };
};
