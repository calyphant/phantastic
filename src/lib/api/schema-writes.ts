import type { Client } from "./client";
import {
  addCheckConstraintApiV1SchemaConnectionIdConstraintsCheckPost,
  addColumnApiV1SchemaConnectionIdColumnsPost,
  addEnumValueApiV1SchemaConnectionIdEnumsEnumNameValuesPost,
  addForeignKeyApiV1SchemaConnectionIdConstraintsFkPost,
  addPrimaryKeyApiV1SchemaConnectionIdConstraintsPkPost,
  addUniqueConstraintApiV1SchemaConnectionIdConstraintsUniquePost,
  alterColumnAtomicApiV1SchemaConnectionIdTablesTableNameColumnsColumnNamePut,
  alterForeignKeyApiV1SchemaConnectionIdConstraintsFkConstraintNamePut,
  alterPolicyApiV1SchemaConnectionIdTablesTableNamePoliciesPolicyNamePatch,
  alterSequenceApiV1SchemaConnectionIdSequencesSequenceNamePatch,
  alterTriggerApiV1SchemaConnectionIdTablesTableNameTriggersTriggerNamePatch,
  createEnumApiV1SchemaConnectionIdEnumsPost,
  createIndexApiV1SchemaConnectionIdIndexesPost,
  createPolicyApiV1SchemaConnectionIdTablesTableNamePoliciesPost,
  createSequenceApiV1SchemaConnectionIdSequencesPost,
  createTableApiV1SchemaConnectionIdTablesPost,
  createTriggerApiV1SchemaConnectionIdTablesTableNameTriggersPost,
  disableRlsApiV1SchemaConnectionIdTablesTableNameRlsDisablePost,
  dropColumnApiV1SchemaConnectionIdColumnsDelete,
  dropConstraintApiV1SchemaConnectionIdConstraintsConstraintNameDelete,
  dropEnumApiV1SchemaConnectionIdEnumsEnumNameDelete,
  dropIndexApiV1SchemaConnectionIdIndexesIndexNameDelete,
  dropPolicyApiV1SchemaConnectionIdTablesTableNamePoliciesPolicyNameDelete,
  dropSequenceApiV1SchemaConnectionIdSequencesSequenceNameDelete,
  dropTableApiV1SchemaConnectionIdTablesTableNameDelete,
  dropTriggerApiV1SchemaConnectionIdTablesTableNameTriggersTriggerNameDelete,
  enableRlsApiV1SchemaConnectionIdTablesTableNameRlsEnablePost,
  forceRlsApiV1SchemaConnectionIdTablesTableNameRlsForcePost,
  grantPrivilegeApiV1SchemaConnectionIdGrantsPost,
  noForceRlsApiV1SchemaConnectionIdTablesTableNameRlsNoForcePost,
  renameEnumValueApiV1SchemaConnectionIdEnumsEnumNameValuesPatch,
  renameForeignKeyApiV1SchemaConnectionIdConstraintsFkConstraintNameRenamePatch,
  renameIndexApiV1SchemaConnectionIdIndexesIndexNameRenamePatch,
  renameTableApiV1SchemaConnectionIdTablesTableNameRenamePatch,
  revokePrivilegeApiV1SchemaConnectionIdGrantsDelete,
  setColumnCommentApiV1SchemaConnectionIdTablesTableNameColumnsColumnNameCommentPut,
  setTableCommentApiV1SchemaConnectionIdTablesTableNameCommentPut,
} from "./generated/sdk.gen";
import type {
  AddCheckConstraintBody,
  AddColumnBody,
  AddEnumValueBody,
  AddForeignKeyBody,
  AddPrimaryKeyBody,
  AddUniqueConstraintBody,
  AlterColumnBody,
  AlterForeignKeyBody,
  AlterPolicyBody,
  AlterSequenceBody,
  AlterTriggerBody,
  CreateEnumBody,
  CreateIndexBody,
  CreatePolicyBody,
  CreateSequenceBody,
  CreateTableBody,
  CreateTriggerBody,
  DropColumnBody,
  DropConstraintBody,
  DropEnumBody,
  DropIndexBody,
  DropPolicyBody,
  DropSequenceBody,
  DropTableBody,
  DropTriggerBody,
  GrantPrivilegeBody,
  RenameEnumValueBody,
  RenameForeignKeyBody,
  RenameIndexBody,
  RenameTableBody,
  RevokePrivilegeBody,
  RlsBody,
  SetCommentBody,
  SqlPreviewResponse,
} from "./generated/types.gen";

// The schema-editor writes (Phase 5 task 8), one per route. Each takes the schema-change flow's
// body and a signal and returns the answer the flow reads; none decides risk, builds SQL or
// retries (C1). Every body names its schema, never relying on the route's `public` default, and
// never carries the legacy `save_as_migration` (CLAUDE.md). Where a route repeats a name in the
// path and the body, the path is read from the body, so the two cannot differ (D14, D19), and a
// drop sends every option in its body and nothing in the query (D11).

/** A write's body as the console sends it: its schema always named, `save_as_migration` never. */
export type SchemaChange<Body> = Omit<Body, "save_as_migration" | "schema_name"> & {
  schema_name: string;
};

type Answer = SqlPreviewResponse;
type Call = { client: Client; connectionId: string; signal?: AbortSignal };

/** Drop `save_as_migration` even if an untyped caller set it: the field is never sent. */
function clean<B extends object>(body: B): B {
  const { save_as_migration: _legacy, ...rest } = body as B & { save_as_migration?: unknown };
  void _legacy;
  return rest as B;
}

const base = (call: Call) => ({
  client: call.client,
  throwOnError: true as const,
  signal: call.signal,
});
const at = (call: Call) => ({ connection_id: call.connectionId });

// --- Tables --------------------------------------------------------------------------------------

export async function createTable(
  call: Call,
  body: SchemaChange<CreateTableBody>
): Promise<Answer> {
  // `table_foreign_keys` is never sent: foreign keys go in `foreign_keys`, in one place (D22).
  const { table_foreign_keys: _unused, ...rest } = body;
  void _unused;
  const { data } = await createTableApiV1SchemaConnectionIdTablesPost({
    ...base(call),
    path: at(call),
    body: clean(rest),
  });
  return data;
}

export async function renameTable(
  call: Call,
  table: string,
  body: SchemaChange<RenameTableBody>
): Promise<Answer> {
  const { data } = await renameTableApiV1SchemaConnectionIdTablesTableNameRenamePatch({
    ...base(call),
    path: { ...at(call), table_name: table },
    body: clean(body),
  });
  return data;
}

export async function setTableComment(
  call: Call,
  table: string,
  body: SchemaChange<SetCommentBody>
): Promise<Answer> {
  const { data } = await setTableCommentApiV1SchemaConnectionIdTablesTableNameCommentPut({
    ...base(call),
    path: { ...at(call), table_name: table },
    body: clean(body),
  });
  return data;
}

/** Every option in the body, nothing in the query: a query option is `400 OPTIONS_MOVED_TO_BODY` (D11). */
export async function dropTable(
  call: Call,
  table: string,
  body: SchemaChange<DropTableBody>
): Promise<Answer> {
  const { data } = await dropTableApiV1SchemaConnectionIdTablesTableNameDelete({
    ...base(call),
    path: { ...at(call), table_name: table },
    body: clean({ cascade: false, ...body }),
  });
  return data;
}

// --- Columns -------------------------------------------------------------------------------------

export async function addColumn(call: Call, body: SchemaChange<AddColumnBody>): Promise<Answer> {
  const { data } = await addColumnApiV1SchemaConnectionIdColumnsPost({
    ...base(call),
    path: at(call),
    body: clean(body),
  });
  return data;
}

/** The atomic `PUT` (D14): the path names come from the body, so they always match it. */
export async function alterColumn(
  call: Call,
  body: SchemaChange<AlterColumnBody>
): Promise<Answer> {
  const { data } =
    await alterColumnAtomicApiV1SchemaConnectionIdTablesTableNameColumnsColumnNamePut({
      ...base(call),
      path: { ...at(call), table_name: body.table_name, column_name: body.column_name },
      body: clean(body),
    });
  return data;
}

export async function setColumnComment(
  call: Call,
  table: string,
  column: string,
  body: SchemaChange<SetCommentBody>
): Promise<Answer> {
  const { data } =
    await setColumnCommentApiV1SchemaConnectionIdTablesTableNameColumnsColumnNameCommentPut({
      ...base(call),
      path: { ...at(call), table_name: table, column_name: column },
      body: clean(body),
    });
  return data;
}

export async function dropColumn(call: Call, body: SchemaChange<DropColumnBody>): Promise<Answer> {
  const { data } = await dropColumnApiV1SchemaConnectionIdColumnsDelete({
    ...base(call),
    path: at(call),
    body: clean({ cascade: false, ...body }),
  });
  return data;
}

// --- Indexes -------------------------------------------------------------------------------------

/** Only the top-level `concurrently` is sent; `index.concurrently` is left unset (D17). */
export async function createIndex(
  call: Call,
  body: SchemaChange<CreateIndexBody>
): Promise<Answer> {
  const { concurrently: _nested, ...index } = body.index;
  void _nested;
  const { data } = await createIndexApiV1SchemaConnectionIdIndexesPost({
    ...base(call),
    path: at(call),
    body: clean({ ...body, index }),
  });
  return data;
}

export async function renameIndex(
  call: Call,
  index: string,
  body: SchemaChange<RenameIndexBody>
): Promise<Answer> {
  const { data } = await renameIndexApiV1SchemaConnectionIdIndexesIndexNameRenamePatch({
    ...base(call),
    path: { ...at(call), index_name: index },
    body: clean(body),
  });
  return data;
}

/** Every option in the body, nothing in the query (D11). */
export async function dropIndex(
  call: Call,
  index: string,
  body: SchemaChange<DropIndexBody>
): Promise<Answer> {
  const { data } = await dropIndexApiV1SchemaConnectionIdIndexesIndexNameDelete({
    ...base(call),
    path: { ...at(call), index_name: index },
    body: clean(body),
  });
  return data;
}

// --- Constraints and foreign keys ----------------------------------------------------------------

export async function addPrimaryKey(
  call: Call,
  body: SchemaChange<AddPrimaryKeyBody>
): Promise<Answer> {
  const { data } = await addPrimaryKeyApiV1SchemaConnectionIdConstraintsPkPost({
    ...base(call),
    path: at(call),
    body: clean(body),
  });
  return data;
}

export async function addUnique(
  call: Call,
  body: SchemaChange<AddUniqueConstraintBody>
): Promise<Answer> {
  const { data } = await addUniqueConstraintApiV1SchemaConnectionIdConstraintsUniquePost({
    ...base(call),
    path: at(call),
    body: clean(body),
  });
  return data;
}

export async function addCheck(
  call: Call,
  body: SchemaChange<AddCheckConstraintBody>
): Promise<Answer> {
  const { data } = await addCheckConstraintApiV1SchemaConnectionIdConstraintsCheckPost({
    ...base(call),
    path: at(call),
    body: clean(body),
  });
  return data;
}

export async function addForeignKey(
  call: Call,
  body: SchemaChange<AddForeignKeyBody>
): Promise<Answer> {
  const { data } = await addForeignKeyApiV1SchemaConnectionIdConstraintsFkPost({
    ...base(call),
    path: at(call),
    body: clean(body),
  });
  return data;
}

/** The path is the body's `constraint_name`: a mismatch is `400 BODY_PATH_MISMATCH` (D19). */
export async function alterForeignKey(
  call: Call,
  body: SchemaChange<AlterForeignKeyBody>
): Promise<Answer> {
  const { data } = await alterForeignKeyApiV1SchemaConnectionIdConstraintsFkConstraintNamePut({
    ...base(call),
    path: { ...at(call), constraint_name: body.constraint_name },
    body: clean(body),
  });
  return data;
}

/** The path is the body's `old_name` (D19). */
export async function renameForeignKey(
  call: Call,
  body: SchemaChange<RenameForeignKeyBody>
): Promise<Answer> {
  const { data } =
    await renameForeignKeyApiV1SchemaConnectionIdConstraintsFkConstraintNameRenamePatch({
      ...base(call),
      path: { ...at(call), constraint_name: body.old_name },
      body: clean(body),
    });
  return data;
}

export async function dropConstraint(
  call: Call,
  constraint: string,
  body: SchemaChange<DropConstraintBody>
): Promise<Answer> {
  const { data } = await dropConstraintApiV1SchemaConnectionIdConstraintsConstraintNameDelete({
    ...base(call),
    path: { ...at(call), constraint_name: constraint },
    body: clean({ cascade: false, ...body }),
  });
  return data;
}

// --- Row-level security, policies and grants -----------------------------------------------------

export type RlsAction = "enable" | "disable" | "force" | "no_force";

const RLS = {
  enable: enableRlsApiV1SchemaConnectionIdTablesTableNameRlsEnablePost,
  disable: disableRlsApiV1SchemaConnectionIdTablesTableNameRlsDisablePost,
  force: forceRlsApiV1SchemaConnectionIdTablesTableNameRlsForcePost,
  no_force: noForceRlsApiV1SchemaConnectionIdTablesTableNameRlsNoForcePost,
} as const;

export async function setRls(
  call: Call,
  action: RlsAction,
  table: string,
  body: SchemaChange<RlsBody>
): Promise<Answer> {
  const { data } = await RLS[action]({
    ...base(call),
    path: { ...at(call), table_name: table },
    body: clean(body) as RlsBody,
  });
  return data;
}

export async function createPolicy(
  call: Call,
  table: string,
  body: SchemaChange<CreatePolicyBody>
): Promise<Answer> {
  const { data } = await createPolicyApiV1SchemaConnectionIdTablesTableNamePoliciesPost({
    ...base(call),
    path: { ...at(call), table_name: table },
    body: clean(body),
  });
  return data;
}

export async function alterPolicy(
  call: Call,
  table: string,
  policy: string,
  body: SchemaChange<AlterPolicyBody>
): Promise<Answer> {
  const { data } = await alterPolicyApiV1SchemaConnectionIdTablesTableNamePoliciesPolicyNamePatch({
    ...base(call),
    path: { ...at(call), table_name: table, policy_name: policy },
    body: clean(body),
  });
  return data;
}

export async function dropPolicy(
  call: Call,
  table: string,
  policy: string,
  body: SchemaChange<DropPolicyBody>
): Promise<Answer> {
  const { data } = await dropPolicyApiV1SchemaConnectionIdTablesTableNamePoliciesPolicyNameDelete({
    ...base(call),
    path: { ...at(call), table_name: table, policy_name: policy },
    body: clean(body),
  });
  return data;
}

export async function grantPrivilege(
  call: Call,
  body: SchemaChange<GrantPrivilegeBody>
): Promise<Answer> {
  const { data } = await grantPrivilegeApiV1SchemaConnectionIdGrantsPost({
    ...base(call),
    path: at(call),
    body: clean(body),
  });
  return data;
}

export async function revokePrivilege(
  call: Call,
  body: SchemaChange<RevokePrivilegeBody>
): Promise<Answer> {
  const { data } = await revokePrivilegeApiV1SchemaConnectionIdGrantsDelete({
    ...base(call),
    path: at(call),
    body: clean(body),
  });
  return data;
}

// --- Triggers ------------------------------------------------------------------------------------

export async function createTrigger(
  call: Call,
  table: string,
  body: SchemaChange<CreateTriggerBody>
): Promise<Answer> {
  const { data } = await createTriggerApiV1SchemaConnectionIdTablesTableNameTriggersPost({
    ...base(call),
    path: { ...at(call), table_name: table },
    body: clean(body),
  });
  return data;
}

export async function alterTrigger(
  call: Call,
  table: string,
  trigger: string,
  body: SchemaChange<AlterTriggerBody>
): Promise<Answer> {
  const { data } = await alterTriggerApiV1SchemaConnectionIdTablesTableNameTriggersTriggerNamePatch(
    {
      ...base(call),
      path: { ...at(call), table_name: table, trigger_name: trigger },
      body: clean(body),
    }
  );
  return data;
}

export async function dropTrigger(
  call: Call,
  table: string,
  trigger: string,
  body: SchemaChange<DropTriggerBody>
): Promise<Answer> {
  const { data } = await dropTriggerApiV1SchemaConnectionIdTablesTableNameTriggersTriggerNameDelete(
    {
      ...base(call),
      path: { ...at(call), table_name: table, trigger_name: trigger },
      body: clean({ cascade: false, ...body }),
    }
  );
  return data;
}

// --- Enums ---------------------------------------------------------------------------------------

export async function createEnum(call: Call, body: SchemaChange<CreateEnumBody>): Promise<Answer> {
  const { data } = await createEnumApiV1SchemaConnectionIdEnumsPost({
    ...base(call),
    path: at(call),
    body: clean(body),
  });
  return data;
}

export async function addEnumValue(
  call: Call,
  enumName: string,
  body: SchemaChange<AddEnumValueBody>
): Promise<Answer> {
  const { data } = await addEnumValueApiV1SchemaConnectionIdEnumsEnumNameValuesPost({
    ...base(call),
    path: { ...at(call), enum_name: enumName },
    body: clean(body),
  });
  return data;
}

export async function renameEnumValue(
  call: Call,
  enumName: string,
  body: SchemaChange<RenameEnumValueBody>
): Promise<Answer> {
  const { data } = await renameEnumValueApiV1SchemaConnectionIdEnumsEnumNameValuesPatch({
    ...base(call),
    path: { ...at(call), enum_name: enumName },
    body: clean(body),
  });
  return data;
}

export async function dropEnum(
  call: Call,
  enumName: string,
  body: SchemaChange<DropEnumBody>
): Promise<Answer> {
  const { data } = await dropEnumApiV1SchemaConnectionIdEnumsEnumNameDelete({
    ...base(call),
    path: { ...at(call), enum_name: enumName },
    body: clean({ cascade: false, ...body }),
  });
  return data;
}

// --- Sequences (numbers as digit strings, D25) ---------------------------------------------------

type Digits = `${bigint}`;
type WithDigits<B, K extends keyof B> = Omit<B, K> & { [P in K]?: Digits | null };

export async function createSequence(
  call: Call,
  body: WithDigits<
    SchemaChange<CreateSequenceBody>,
    "increment" | "max_value" | "min_value" | "start_value"
  >
): Promise<Answer> {
  const { data } = await createSequenceApiV1SchemaConnectionIdSequencesPost({
    ...base(call),
    path: at(call),
    body: clean(body) as CreateSequenceBody,
  });
  return data;
}

/** `schema_name` goes in the query on this route only; the body carries the changed fields. */
export async function alterSequence(
  call: Call,
  schema: string,
  sequence: string,
  body: WithDigits<
    Omit<AlterSequenceBody, "save_as_migration">,
    "increment" | "max_value" | "min_value" | "restart"
  >
): Promise<Answer> {
  const { data } = await alterSequenceApiV1SchemaConnectionIdSequencesSequenceNamePatch({
    ...base(call),
    path: { ...at(call), sequence_name: sequence },
    query: { schema_name: schema },
    body: clean(body) as AlterSequenceBody,
  });
  return data;
}

export async function dropSequence(
  call: Call,
  sequence: string,
  body: SchemaChange<DropSequenceBody>
): Promise<Answer> {
  const { data } = await dropSequenceApiV1SchemaConnectionIdSequencesSequenceNameDelete({
    ...base(call),
    path: { ...at(call), sequence_name: sequence },
    body: clean({ cascade: false, ...body }),
  });
  return data;
}
