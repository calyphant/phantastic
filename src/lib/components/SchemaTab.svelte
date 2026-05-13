<!-- src/lib/components/SchemaTab.svelte -->
<script lang="ts">
  import { createCalyphantApi } from "$lib/api";
  import { toast } from "$lib/stores/toast.svelte";
  import type {
    SchemaTableDetails,
    SchemaColumn,
    SchemaIndex,
    SchemaForeignKey,
    SchemaPolicy,
    SchemaPolicyCapabilities,
    SchemaPolicyDefinition,
    SchemaPolicyExpression,
    SchemaPolicyCommand,
    SchemaPolicyMode,
    SqlPreviewResponse,
  } from "$lib/api";

  // ── AST builder types ──
  type OperandKind = "column" | "literal" | "auth_uid" | "auth_jwt_claim" | "current_user" | "current_role";
  type BackendOperand = Extract<SchemaPolicyExpression, { kind: string }>;

  type ExprOperator =
    | "AND" | "OR" | "NOT"
    | "=" | "!=" | ">" | ">=" | "<" | "<="
    | "IS NULL" | "IS NOT NULL" | "IN";

  interface AstNode {
    id: string;
    kind: "binary" | "unary" | "operand";
    operator?: ExprOperator;
    left?: AstNode;
    right?: AstNode | AstNode[];
    expression?: AstNode;
    operandKind?: OperandKind;
    column?: string;
    value?: string;
    claim?: string;
  }

  interface Props {
    connId: string;
    tableName: string;
    slug: string;
    workspaceSlug: string;
    isReadOnly: boolean;
    details: SchemaTableDetails | null;
    loading: boolean;
    onrefresh: () => void;
  }

  let { connId, tableName, slug, workspaceSlug, isReadOnly, details, loading, onrefresh }: Props = $props();

  const api = createCalyphantApi({ baseUrl: "/api/v1" });

  // ── Section collapse state ──
  let collapsed = $state<Record<string, boolean>>({
    overview: false,
    columns: false,
    constraints: false,
    indexes: false,
    relationships: false,
    policies: false,
    permissions: false,
    activity: false,
    settings: false,
  });

  function toggle(section: string) {
    collapsed[section] = !collapsed[section];
  }

  // ── Column types + index methods (fetched once) ──
  let columnTypes = $state<Array<{ type: string; name: string; requires_extension: string | null; smart_defaults?: Array<{ label: string; value: string }> }>>([]);
  let indexMethods = $state<Array<{ method: string; requires_extension: string | null; description: string }>>([]);
  let policyCapabilities = $state<SchemaPolicyCapabilities | null>(null);
  let metaLoaded = $state(false);
  const emptyIndexes: SchemaIndex[] = [];
  const emptyForeignKeys: SchemaForeignKey[] = [];
  const defaultPolicyCommands: SchemaPolicyCommand[] = ["SELECT", "INSERT", "UPDATE", "DELETE", "ALL"];
  const defaultPolicyModes: SchemaPolicyMode[] = ["PERMISSIVE", "RESTRICTIVE"];

  async function loadMeta() {
    if (metaLoaded) return;
    const [ct, im, pc] = await Promise.all([
      api.engine.schema.columnTypes(),
      api.engine.schema.indexMethods(),
      api.engine.schema.policyCapabilities(),
    ]);
    if (ct.ok) columnTypes = ct.data.column_types;
    if (im.ok) indexMethods = im.data.index_methods;
    if (pc.ok) policyCapabilities = pc.data;
    metaLoaded = true;
  }

  $effect(() => {
    if (details) loadMeta();
  });

  const routeWorkspaceSlug = $derived(workspaceSlug || slug);
  const schemaIndexes = $derived(details?.indexes ?? emptyIndexes);
  const schemaForeignKeys = $derived(details?.foreign_keys ?? emptyForeignKeys);
  const policyCommands = $derived(
    policyCapabilities?.policy_commands.length ? policyCapabilities.policy_commands : defaultPolicyCommands
  );
  const policyModes = $derived(
    policyCapabilities?.policy_modes.length ? policyCapabilities.policy_modes : defaultPolicyModes
  );

  function formatCapabilityLabel(value: string): string {
    return value.replaceAll("_", " ");
  }

  function confirmToken(token: string | null | undefined): string | undefined {
    return token ?? undefined;
  }

  function toDomIdPart(value: string | number): string {
    return String(value)
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, "-")
      .replace(/^-+|-+$/g, "") || "field";
  }

  function fieldId(...parts: Array<string | number>): string {
    return parts.map(toDomIdPart).join("-");
  }

  function enabledPolicyFeatures(): string[] {
    if (!policyCapabilities) return [];
    return Object.entries(policyCapabilities.features)
      .filter(([, enabled]) => enabled)
      .map(([feature]) => formatCapabilityLabel(feature));
  }

  // ── SQL Preview modal ──
  let sqlPreview = $state<SqlPreviewResponse | null>(null);
  let sqlPreviewAction = $state<(() => Promise<void>) | null>(null);
  let sqlPreviewLabel = $state("");

  function showSqlPreview(res: SqlPreviewResponse, label: string, onApply: () => Promise<void>) {
    sqlPreview = res;
    sqlPreviewLabel = label;
    sqlPreviewAction = onApply;
  }

  function closeSqlPreview() {
    sqlPreview = null;
    sqlPreviewAction = null;
  }

  async function applySqlPreview() {
    if (!sqlPreviewAction) return;
    await sqlPreviewAction();
    closeSqlPreview();
  }

  // ══════════════════════════════════════════════
  // COLUMNS
  // ══════════════════════════════════════════════
  let expandedCol = $state<string | null>(null);
  let addingColumn = $state(false);
  let savingCol = $state(false);
  let droppingCol = $state<string | null>(null);

  interface ColForm {
    name: string;
    data_type: string;
    nullable: boolean;
    default: string;
    comment: string;
    vector_dimensions: string;
  }

  const defaultColForm = (): ColForm => ({ name: "", data_type: "text", nullable: true, default: "", comment: "", vector_dimensions: "" });
  let colForm = $state<ColForm>(defaultColForm());
  let editColOriginal = $state<SchemaColumn | null>(null);

  function openColEdit(col: SchemaColumn) {
    if (isReadOnly) return;
    expandedCol = col.name;
    addingColumn = false;
    editColOriginal = col;
    colForm = {
      name: col.name,
      data_type: col.data_type,
      nullable: col.nullable,
      default: col.default ?? "",
      comment: col.comment ?? "",
      vector_dimensions: "",
    };
    loadMeta();
  }

  function openAddColumn() {
    if (isReadOnly) return;
    addingColumn = true;
    expandedCol = "__new__";
    editColOriginal = null;
    colForm = defaultColForm();
    loadMeta();
  }

  function closeColEdit() {
    expandedCol = null;
    addingColumn = false;
    editColOriginal = null;
  }

  async function saveColumn(dry = false) {
    savingCol = true;
    try {
      if (addingColumn) {
        const res = await api.engine.schema.addColumn(connId, {
          table_name: tableName,
          column: {
            name: colForm.name,
            data_type: colForm.data_type,
            nullable: colForm.nullable,
            default: colForm.default || null,
            comment: colForm.comment || null,
            vector_dimensions: colForm.vector_dimensions ? Number(colForm.vector_dimensions) : null,
          },
          dry_run: dry,
        });
        if (!res.ok) { toast.error("Failed", res.error.error); return; }
        if (dry) { showSqlPreview(res.data, "Add column", () => saveColumn(false)); return; }
        toast.success("Column added");
        closeColEdit();
        onrefresh();
      } else if (editColOriginal) {
        const res = await api.engine.schema.alterColumn(connId, {
          table_name: tableName,
          column_name: editColOriginal.name,
          new_name: colForm.name !== editColOriginal.name ? colForm.name : undefined,
          new_type: colForm.data_type !== editColOriginal.data_type ? colForm.data_type : undefined,
          set_nullable: colForm.nullable !== editColOriginal.nullable ? colForm.nullable : undefined,
          set_default: colForm.default && colForm.default !== (editColOriginal.default ?? "") ? colForm.default : undefined,
          drop_default: !colForm.default && !!editColOriginal.default ? true : undefined,
          dry_run: dry,
        });
        if (!res.ok) { toast.error("Failed", res.error.error); return; }
        if (dry) { showSqlPreview(res.data, "Alter column", () => saveColumn(false)); return; }
        toast.success("Column updated");
        closeColEdit();
        onrefresh();
      }
    } finally {
      savingCol = false;
    }
  }

  async function dropColumn(colName: string) {
    if (!confirm(`Drop column "${colName}"? This cannot be undone.`)) return;
    droppingCol = colName;
    try {
      const res = await api.engine.schema.dropColumn(connId, { table_name: tableName, column_name: colName, dry_run: false });
      if (!res.ok) { toast.error("Failed", res.error.error); return; }
      if (res.data.requires_confirmation) {
        showSqlPreview(res.data, `Drop column ${colName}`, async () => {
          const r2 = await api.engine.schema.dropColumn(connId, { table_name: tableName, column_name: colName, confirmed: true, confirm_token: confirmToken(res.data.confirm_token) });
          if (!r2.ok) { toast.error("Failed", r2.error.error); return; }
          toast.success("Column dropped"); onrefresh();
        });
        return;
      }
      toast.success("Column dropped");
      onrefresh();
    } finally {
      droppingCol = null;
    }
  }

  // ══════════════════════════════════════════════
  // INDEXES
  // ══════════════════════════════════════════════
  let addingIndex = $state(false);
  let savingIndex = $state(false);

  interface IdxForm { name: string; columns: string; unique: boolean; method: string; predicate: string; }
  let idxForm = $state<IdxForm>({ name: "", columns: "", unique: false, method: "btree", predicate: "" });

  function openAddIndex() { if (isReadOnly) return; addingIndex = true; loadMeta(); }
  function closeAddIndex() { addingIndex = false; idxForm = { name: "", columns: "", unique: false, method: "btree", predicate: "" }; }

  async function saveIndex(dry = false) {
    savingIndex = true;
    try {
      const cols = idxForm.columns.split(",").map(s => s.trim()).filter(Boolean);
      const res = await api.engine.schema.createIndex(connId, {
        table_name: tableName,
        index: {
          name: idxForm.name,
          columns: cols,
          unique: idxForm.unique,
          method: idxForm.method,
          predicate: idxForm.predicate || null,
        },
        dry_run: dry,
      });
      if (!res.ok) { toast.error("Failed", res.error.error); return; }
      if (dry) { showSqlPreview(res.data, "Create index", () => saveIndex(false)); return; }
      toast.success("Index created"); closeAddIndex(); onrefresh();
    } finally { savingIndex = false; }
  }

  async function dropIndex(indexName: string) {
    if (!confirm(`Drop index "${indexName}"?`)) return;
    const res = await api.engine.schema.dropIndex(connId, indexName, { schema_name: "public" });
    if (!res.ok) { toast.error("Failed", res.error.error); return; }
    if (res.data.requires_confirmation) {
      showSqlPreview(res.data, `Drop index ${indexName}`, async () => {
        const r2 = await api.engine.schema.dropIndex(connId, indexName, { confirmed: true, confirm_token: confirmToken(res.data.confirm_token) });
        if (!r2.ok) { toast.error("Failed", r2.error.error); return; }
        toast.success("Index dropped"); onrefresh();
      });
      return;
    }
    toast.success("Index dropped"); onrefresh();
  }

  // ══════════════════════════════════════════════
  // CONSTRAINTS
  // ══════════════════════════════════════════════
  let addingConstraint = $state<"unique" | "check" | null>(null);
  let savingConstraint = $state(false);
  interface ConstraintForm { name: string; columns: string; expression: string; operator: string; value: string; column: string; }
  let constraintForm = $state<ConstraintForm>({ name: "", columns: "", expression: "", operator: ">", value: "", column: "" });

  function openAddConstraint(type: "unique" | "check") { if (isReadOnly) return; addingConstraint = type; }
  function closeAddConstraint() { addingConstraint = null; constraintForm = { name: "", columns: "", expression: "", operator: ">", value: "", column: "" }; }

  async function saveConstraint(dry = false) {
    savingConstraint = true;
    try {
      let res;
      if (addingConstraint === "unique") {
        const cols = constraintForm.columns.split(",").map(s => s.trim()).filter(Boolean);
        res = await api.engine.schema.addUniqueConstraint(connId, { table: tableName, name: constraintForm.name, columns: cols, dry_run: dry });
      } else {
        res = await api.engine.schema.addCheckConstraint(connId, { table: tableName, name: constraintForm.name, column_name: constraintForm.column, constraint: { operator: constraintForm.operator, value: constraintForm.value }, dry_run: dry });
      }
      if (!res.ok) { toast.error("Failed", res.error.error); return; }
      if (dry) { showSqlPreview(res.data, `Add ${addingConstraint} constraint`, () => saveConstraint(false)); return; }
      toast.success("Constraint added"); closeAddConstraint(); onrefresh();
    } finally { savingConstraint = false; }
  }

  async function dropConstraint(name: string) {
    if (!confirm(`Drop constraint "${name}"?`)) return;
    const res = await api.engine.schema.dropConstraint(connId, name, { table: tableName });
    if (!res.ok) { toast.error("Failed", res.error.error); return; }
    if (res.data.requires_confirmation) {
      showSqlPreview(res.data, `Drop constraint ${name}`, async () => {
        const r2 = await api.engine.schema.dropConstraint(connId, name, { table: tableName, confirmed: true, confirm_token: confirmToken(res.data.confirm_token) });
        if (!r2.ok) { toast.error("Failed", r2.error.error); return; }
        toast.success("Constraint dropped"); onrefresh();
      });
      return;
    }
    toast.success("Constraint dropped"); onrefresh();
  }

  // ══════════════════════════════════════════════
  // RELATIONSHIPS (FK)
  // ══════════════════════════════════════════════
  let addingFk = $state(false);
  let savingFk = $state(false);
  type ForeignKeyAction = "NO ACTION" | "RESTRICT" | "CASCADE" | "SET NULL" | "SET DEFAULT";
  interface FkForm { name: string; columns: string; ref_table: string; ref_columns: string; on_delete: ForeignKeyAction; on_update: ForeignKeyAction; }
  let fkForm = $state<FkForm>({ name: "", columns: "", ref_table: "", ref_columns: "", on_delete: "NO ACTION", on_update: "NO ACTION" });

  function openAddFk() { if (isReadOnly) return; addingFk = true; }
  function closeAddFk() { addingFk = false; fkForm = { name: "", columns: "", ref_table: "", ref_columns: "", on_delete: "NO ACTION", on_update: "NO ACTION" }; }

  async function saveFk(dry = false) {
    savingFk = true;
    try {
      const res = await api.engine.schema.addForeignKey(connId, {
        table: tableName,
        name: fkForm.name,
        columns: fkForm.columns.split(",").map(s => s.trim()).filter(Boolean),
        ref_table: fkForm.ref_table,
        ref_columns: fkForm.ref_columns.split(",").map(s => s.trim()).filter(Boolean),
        on_delete: fkForm.on_delete,
        on_update: fkForm.on_update,
        dry_run: dry,
      });
      if (!res.ok) { toast.error("Failed", res.error.error); return; }
      if (dry) { showSqlPreview(res.data, "Add foreign key", () => saveFk(false)); return; }
      toast.success("Foreign key added"); closeAddFk(); onrefresh();
    } finally { savingFk = false; }
  }

  // ══════════════════════════════════════════════
  // POLICIES
  // ══════════════════════════════════════════════
  let policiesData = $state<{ rls: { enabled: boolean; forced: boolean }; policies: SchemaPolicy[] } | null>(null);
  let loadingPolicies = $state(false);
  let policiesLoaded = $state(false);
  let togglingRls = $state(false);
  let addingPolicy = $state(false);
  let expandedPolicy = $state<string | null>(null);
  let savingPolicy = $state(false);

  interface PolicyForm {
    name: string;
    command: SchemaPolicyCommand;
    mode: SchemaPolicyMode;
    roles: string;
    using: string;
    with_check: string;
  }

  const defaultPolicyForm = (): PolicyForm => ({
    name: "",
    command: "SELECT",
    mode: "PERMISSIVE",
    roles: "authenticated",
    using: "",
    with_check: "",
  });

  let policyForm = $state<PolicyForm>(defaultPolicyForm());

  // ── AST builder state ──
  let usingAst = $state<AstNode | null>(null);
  let withCheckAst = $state<AstNode | null>(null);

  function makeId(): string {
    return Math.random().toString(36).slice(2, 8);
  }

  function makeOperand(operandKind: OperandKind = "column"): AstNode {
    return { id: makeId(), kind: "operand", operandKind, column: "", value: "", claim: "" };
  }

  function makeBinary(operator: ExprOperator = "="): AstNode {
    return {
      id: makeId(),
      kind: "binary",
      operator,
      left: makeOperand("column"),
      right: makeOperand("auth_uid"),
    };
  }

  function operandToBackend(node: AstNode): BackendOperand | null {
    if (node.kind !== "operand") return null;
    if (node.operandKind === "column") return { kind: "column", column: node.column ?? "" };
    if (node.operandKind === "literal") return { kind: "literal", value: node.value ?? "" };
    if (node.operandKind === "auth_uid") return { kind: "auth_uid" };
    if (node.operandKind === "current_user") return { kind: "current_user" };
    if (node.operandKind === "current_role") return { kind: "current_role" };
    if (node.operandKind === "auth_jwt_claim") return { kind: "auth_jwt_claim", claim: node.claim ?? "" };
    return null;
  }

  // Converts our UI AstNode into the SchemaPolicyExpression shape the backend expects
  function astToBackend(node: AstNode): SchemaPolicyExpression | null {
    if (!node) return null;
    if (node.kind === "operand") {
      return operandToBackend(node);
    }
    if (node.kind === "unary" && node.operator === "NOT" && node.expression) {
      const expression = astToBackend(node.expression);
      return expression ? { operator: "NOT", expression } : null;
    }
    if (node.kind === "binary" && node.operator && node.left) {
      const left = astToBackend(node.left);
      if (!left) return null;
      if (node.operator === "IS NULL" || node.operator === "IS NOT NULL") {
        return { operator: node.operator, left };
      }
      if (node.operator === "IN" && Array.isArray(node.right)) {
        const right = node.right
          .map((child) => operandToBackend(child))
          .filter((child): child is BackendOperand => child !== null);
        return { operator: "IN", left, right };
      }
      const rightNode = Array.isArray(node.right) ? null : node.right;
      const right = rightNode ? astToBackend(rightNode) : null;
      if (!right) return null;
      return {
        operator: node.operator as Exclude<ExprOperator, "NOT" | "IS NULL" | "IS NOT NULL" | "IN">,
        left,
        right,
      };
    }
    return null;
  }

  // Depth guard — reads from policyCapabilities if available, default 5
  function maxDepth(): number {
    return policyCapabilities?.limits?.max_expression_depth ?? 5;
  }

  function nodeDepth(node: AstNode | null, d = 0): number {
    if (!node) return d;
    if (node.kind === "operand") return d;
    if (node.kind === "unary") return nodeDepth(node.expression ?? null, d + 1);
    const leftD = nodeDepth(node.left ?? null, d + 1);
    const rightD = Array.isArray(node.right)
      ? node.right.length
        ? Math.max(...node.right.map((child) => nodeDepth(child, d + 1)))
        : d + 1
      : nodeDepth(node.right ?? null, d + 1);
    return Math.max(leftD, rightD);
  }

  function canNest(node: AstNode): boolean {
    return nodeDepth(node) < maxDepth() - 1;
  }

  function setBinaryOperator(node: AstNode, operator: ExprOperator): AstNode {
    if (node.kind !== "binary") return node;

    let right: AstNode | AstNode[] | undefined = node.right;
    if (operator === "IS NULL" || operator === "IS NOT NULL") {
      right = undefined;
    } else if (operator === "IN") {
      right = Array.isArray(node.right) && node.right.length ? node.right : [makeOperand("literal")];
    } else if (operator === "AND" || operator === "OR") {
      right = !Array.isArray(node.right) && node.right && node.right.kind !== "operand" ? node.right : makeBinary();
    } else {
      right = !Array.isArray(node.right) && node.right?.kind === "operand" ? node.right : makeOperand("auth_uid");
    }

    return { ...node, operator, left: node.left ?? makeOperand("column"), right };
  }

  // Mutate helpers — return a new tree (Svelte $state reactivity)
  function updateNode(root: AstNode, id: string, updater: (n: AstNode) => AstNode): AstNode {
    if (root.id === id) return updater(root);
    return {
      ...root,
      left: root.left ? updateNode(root.left, id, updater) : undefined,
      right: Array.isArray(root.right)
        ? root.right.map((child) => updateNode(child, id, updater))
        : root.right ? updateNode(root.right, id, updater) : undefined,
      expression: root.expression ? updateNode(root.expression, id, updater) : undefined,
    };
  }

  function patchUsing(id: string, updater: (n: AstNode) => AstNode) {
    if (usingAst) usingAst = updateNode(usingAst, id, updater);
  }

  function patchCheck(id: string, updater: (n: AstNode) => AstNode) {
    if (withCheckAst) withCheckAst = updateNode(withCheckAst, id, updater);
  }

  // Sync ast state when opening a policy (converts existing raw SQL to a minimal AST if recognisable)
  function initAstFromForm() {
    if (policyForm.using.trim()) {
      const match = /^(\w+)\s*=\s*auth\.uid\(\)$/.exec(policyForm.using.trim());
      usingAst = match
        ? {
            id: makeId(),
            kind: "binary",
            operator: "=",
            left: { id: makeId(), kind: "operand", operandKind: "column", column: match[1] },
            right: { id: makeId(), kind: "operand", operandKind: "auth_uid" },
          }
        : makeBinary();
    } else {
      usingAst = null;
    }

    if (policyForm.with_check.trim()) {
      const match = /^(\w+)\s*=\s*auth\.uid\(\)$/.exec(policyForm.with_check.trim());
      withCheckAst = match
        ? {
            id: makeId(),
            kind: "binary",
            operator: "=",
            left: { id: makeId(), kind: "operand", operandKind: "column", column: match[1] },
            right: { id: makeId(), kind: "operand", operandKind: "auth_uid" },
          }
        : makeBinary();
    } else {
      withCheckAst = null;
    }
  }

  async function loadPolicies() {
    if (policiesLoaded) return;
    loadingPolicies = true;
    try {
      const res = await api.engine.schema.listPolicies(connId, tableName);
      if (res.ok) { policiesData = { rls: res.data.rls, policies: res.data.policies }; policiesLoaded = true; }
    } finally { loadingPolicies = false; }
  }

  $effect(() => {
    if (!collapsed.policies && details) loadPolicies();
  });

  async function toggleRls(enable: boolean) {
    togglingRls = true;
    try {
      const res = enable
        ? await api.engine.schema.enableRls(connId, tableName)
        : await api.engine.schema.disableRls(connId, tableName);
      if (!res.ok) { toast.error("Failed", res.error.error); return; }
      if (res.data.requires_confirmation) {
        showSqlPreview(res.data, enable ? "Enable RLS" : "Disable RLS", async () => {
          const r2 = enable
            ? await api.engine.schema.enableRls(connId, tableName, { confirmed: true, confirm_token: confirmToken(res.data.confirm_token) })
            : await api.engine.schema.disableRls(connId, tableName, { confirmed: true, confirm_token: confirmToken(res.data.confirm_token) });
          if (!r2.ok) { toast.error("Failed", r2.error.error); return; }
          toast.success(enable ? "RLS enabled" : "RLS disabled");
          policiesLoaded = false; loadPolicies();
        });
        return;
      }
      toast.success(enable ? "RLS enabled" : "RLS disabled");
      policiesLoaded = false; loadPolicies();
    } finally { togglingRls = false; }
  }

  async function toggleForceRls(force: boolean) {
    const res = force
      ? await api.engine.schema.forceRls(connId, tableName)
      : await api.engine.schema.noForceRls(connId, tableName);
    if (!res.ok) { toast.error("Failed", res.error.error); return; }
    toast.success(force ? "Force RLS on" : "Force RLS off");
    policiesLoaded = false; loadPolicies();
  }

  function openAddPolicy() {
    if (isReadOnly) return;
    addingPolicy = true;
    expandedPolicy = null;
    policyForm = defaultPolicyForm();
    usingAst = null;
    withCheckAst = null;
    loadMeta();
  }

  function closeAddPolicy() { addingPolicy = false; expandedPolicy = null; }

  function openEditPolicy(p: SchemaPolicy) {
    if (isReadOnly) return;
    expandedPolicy = p.name;
    addingPolicy = false;
    policyForm = {
      name: p.name,
      command: p.command,
      mode: p.permissive,
      roles: p.roles.join(", "),
      using: p.using ?? "",
      with_check: p.with_check ?? "",
    };
    initAstFromForm();
  }

  async function savePolicy(dry = false) {
    savingPolicy = true;
    try {
      const compiledUsing = showUsing && usingAst ? astToBackend(usingAst) : null;
      const compiledCheck = showWithCheck && withCheckAst ? astToBackend(withCheckAst) : null;
      const def: SchemaPolicyDefinition = {
        name: policyForm.name,
        command: policyForm.command,
        mode: policyForm.mode,
        roles: policyForm.roles.split(",").map(s => s.trim()).filter(Boolean),
        using: compiledUsing,
        with_check: compiledCheck,
      };

      if (addingPolicy) {
        const res = await api.engine.schema.createPolicy(connId, tableName, { policy: def, dry_run: dry });
        if (!res.ok) { toast.error("Failed", res.error.error); return; }
        if (dry) { showSqlPreview(res.data, "Create policy", () => savePolicy(false)); return; }
        toast.success("Policy created"); closeAddPolicy(); policiesLoaded = false; loadPolicies();
      } else if (expandedPolicy) {
        const res = await api.engine.schema.alterPolicy(connId, tableName, expandedPolicy, {
          new_name: policyForm.name !== expandedPolicy ? policyForm.name : undefined,
          roles: def.roles,
          using: compiledUsing,
          with_check: compiledCheck,
          dry_run: dry,
        });
        if (!res.ok) { toast.error("Failed", res.error.error); return; }
        if (dry) { showSqlPreview(res.data, "Alter policy", () => savePolicy(false)); return; }
        toast.success("Policy updated"); closeAddPolicy(); policiesLoaded = false; loadPolicies();
      }
    } finally { savingPolicy = false; }
  }

  async function dropPolicy(name: string) {
    if (!confirm(`Drop policy "${name}"?`)) return;
    const res = await api.engine.schema.dropPolicy(connId, tableName, name, {});
    if (!res.ok) { toast.error("Failed", res.error.error); return; }
    if (res.data.requires_confirmation) {
      showSqlPreview(res.data, `Drop policy ${name}`, async () => {
        const r2 = await api.engine.schema.dropPolicy(connId, tableName, name, { confirmed: true, confirm_token: confirmToken(res.data.confirm_token) });
        if (!r2.ok) { toast.error("Failed", r2.error.error); return; }
        toast.success("Policy dropped"); policiesLoaded = false; loadPolicies();
      });
      return;
    }
    toast.success("Policy dropped"); policiesLoaded = false; loadPolicies();
  }

  // ══════════════════════════════════════════════
  // SETTINGS
  // ══════════════════════════════════════════════
  let renamingTable = $state(false);
  let newTableName = $state("");
  let savingRename = $state(false);
  let droppingTable = $state(false);
  let tableComment = $derived(details?.comment ?? "");
  let savingComment = $state(false);

  async function saveTableComment() {
    savingComment = true;
    try {
      const res = await api.engine.schema.setTableComment(connId, tableName, { comment: tableComment || null });
      if (!res.ok) { toast.error("Failed", res.error.error); return; }
      toast.success("Comment saved"); onrefresh();
    } finally { savingComment = false; }
  }

  async function renameTable() {
    if (!newTableName.trim()) return;
    savingRename = true;
    try {
      const res = await api.engine.schema.renameTable(connId, tableName, { new_name: newTableName.trim() });
      if (!res.ok) { toast.error("Failed", res.error.error); return; }
      toast.success("Table renamed");
      renamingTable = false;
      // Navigate to new table name
      window.location.href = `/w/${routeWorkspaceSlug}/connections/${connId}/tables/${newTableName.trim()}`;
    } finally { savingRename = false; }
  }

  async function dropTable() {
    if (!confirm(`Permanently drop table "${tableName}"? ALL DATA WILL BE LOST.`)) return;
    if (!confirm(`Are you absolutely sure? Type the table name to confirm.`)) return;
    droppingTable = true;
    try {
      const res = await api.engine.schema.dropTable(connId, tableName, {});
      if (!res.ok) { toast.error("Failed", res.error.error); return; }
      if (res.data.requires_confirmation) {
        showSqlPreview(res.data, `DROP TABLE ${tableName}`, async () => {
          const r2 = await api.engine.schema.dropTable(connId, tableName, { confirmed: true, confirm_token: confirmToken(res.data.confirm_token) });
          if (!r2.ok) { toast.error("Failed", r2.error.error); return; }
          window.location.href = `/w/${routeWorkspaceSlug}/connections/${connId}/tables`;
        });
        return;
      }
      window.location.href = `/w/${routeWorkspaceSlug}/connections/${connId}/tables`;
    } finally { droppingTable = false; }
  }

  // ── policy command options that show USING / WITH CHECK ──
  const showUsing = $derived(["SELECT", "UPDATE", "DELETE", "ALL"].includes(policyForm.command));
  const showWithCheck = $derived(["INSERT", "UPDATE", "ALL"].includes(policyForm.command));

  // ── derived stats ──
  const rlsEnabled = $derived(policiesData?.rls.enabled ?? details?.rls?.enabled ?? false);
  const rlsForced = $derived(policiesData?.rls.forced ?? details?.rls?.forced ?? false);
</script>

{#if loading}
  <div class="schema-loading">
    <div class="schema-loading__spinner"></div>
    <p>Loading schema…</p>
  </div>
{:else if !details}
  <div class="schema-empty">
    <p>No schema data. Click refresh to load.</p>
    <button class="btn btn--ghost" onclick={onrefresh}>Refresh</button>
  </div>
{:else}
<div class="schema-doc">
  {#snippet astNode(node: AstNode, patch: (id: string, u: (n: AstNode) => AstNode) => void, columns: Array<{name: string}>, depth: number)}
    <div class="ast-node" class:ast-node--deep={depth > 0}>
      {#if node.kind === "operand"}
        <div class="ast-operand">
          <select
            class="ast-select ast-select--kind"
            value={node.operandKind}
            onchange={(e) => patch(node.id, (n) => ({ ...n, operandKind: (e.target as HTMLSelectElement).value as OperandKind }))}>
            <option value="column">Column</option>
            <option value="literal">Literal</option>
            <option value="auth_uid">auth.uid()</option>
            <option value="auth_jwt_claim">JWT claim</option>
            <option value="current_user">current_user</option>
            <option value="current_role">current_role</option>
          </select>
          {#if node.operandKind === "column"}
            <select
              class="ast-select ast-select--col"
              value={node.column}
              onchange={(e) => patch(node.id, (n) => ({ ...n, column: (e.target as HTMLSelectElement).value }))}>
              <option value="">— pick column —</option>
              {#each columns as c (c.name)}
                <option value={c.name}>{c.name}</option>
              {/each}
            </select>
          {:else if node.operandKind === "literal"}
            <input
              class="ast-input"
              type="text"
              placeholder="value"
              value={node.value ?? ""}
              oninput={(e) => patch(node.id, (n) => ({ ...n, value: (e.target as HTMLInputElement).value }))} />
          {:else if node.operandKind === "auth_jwt_claim"}
            <input
              class="ast-input"
              type="text"
              placeholder="claim name e.g. workspace_id"
              value={node.claim ?? ""}
              oninput={(e) => patch(node.id, (n) => ({ ...n, claim: (e.target as HTMLInputElement).value }))} />
          {/if}
        </div>
      {:else if node.kind === "binary"}
        <div class="ast-binary">
          <div class="ast-binary__left">
            {@render astNode(node.left!, patch, columns, depth + 1)}
          </div>
          <select
            class="ast-select ast-select--op"
            value={node.operator}
            onchange={(e) => patch(node.id, (n) => setBinaryOperator(n, (e.target as HTMLSelectElement).value as ExprOperator))}>
            {#each ["=", "!=", ">", ">=", "<", "<=", "AND", "OR", "IS NULL", "IS NOT NULL", "IN"] as op (op)}
              <option value={op}>{op}</option>
            {/each}
          </select>
          {#if node.operator !== "IS NULL" && node.operator !== "IS NOT NULL"}
            <div class="ast-binary__right">
              {#if node.operator === "IN"}
                <div class="ast-in-list">
                  {#each (Array.isArray(node.right) ? node.right : []) as rn (rn.id)}
                    {@render astNode(rn, patch, columns, depth + 1)}
                  {/each}
                  <button
                    type="button"
                    class="ast-add-btn"
                    onclick={() => patch(node.id, (n) => ({ ...n, right: [...(Array.isArray(n.right) ? n.right : []), makeOperand("literal")] }))}>
                    + value
                  </button>
                </div>
              {:else if node.operator === "AND" || node.operator === "OR"}
                {@render astNode((!Array.isArray(node.right) && node.right ? node.right : makeBinary()), patch, columns, depth + 1)}
              {:else}
                {@render astNode((!Array.isArray(node.right) && node.right ? node.right : makeOperand()), patch, columns, depth + 1)}
              {/if}
            </div>
          {/if}
          {#if canNest(node)}
            <div class="ast-node-actions">
              <button
                type="button"
                class="ast-action-btn"
                onclick={() => patch(node.id, (n) => ({ id: makeId(), kind: "binary", operator: "AND", left: n, right: makeBinary() }))}>
                AND
              </button>
              <button
                type="button"
                class="ast-action-btn"
                onclick={() => patch(node.id, (n) => ({ id: makeId(), kind: "binary", operator: "OR", left: n, right: makeBinary() }))}>
                OR
              </button>
              <button
                type="button"
                class="ast-action-btn"
                onclick={() => patch(node.id, (n) => ({ id: makeId(), kind: "unary", operator: "NOT", expression: n }))}>
                NOT
              </button>
            </div>
          {/if}
        </div>
      {:else if node.kind === "unary" && node.operator === "NOT"}
        <div class="ast-unary">
          <span class="ast-not-label">NOT</span>
          {@render astNode(node.expression!, patch, columns, depth + 1)}
          <button
            type="button"
            class="ast-action-btn ast-action-btn--remove"
            onclick={() => patch(node.id, (n) => n.expression!)}>
            unwrap
          </button>
        </div>
      {/if}
    </div>
  {/snippet}

  <!-- ══ OVERVIEW ══ -->
  <div class="schema-section">
    <button class="section-head" onclick={() => toggle('overview')}>
      <span class="section-head__chevron" class:rotated={collapsed.overview}>
        <svg width="12" height="12" viewBox="0 0 12 12" fill="none"><path d="M3 4.5l3 3 3-3" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/></svg>
      </span>
      <span class="section-head__title">Overview</span>
      <span class="section-head__meta">{details.kind} · {details.schema}</span>
    </button>
    {#if !collapsed.overview}
      <div class="overview-grid">
        <div class="stat-card">
          <span class="stat-card__val">{details.row_count_estimate.toLocaleString()}</span>
          <span class="stat-card__label">rows (est.)</span>
        </div>
        <div class="stat-card">
          <span class="stat-card__val">{details.columns.length}</span>
          <span class="stat-card__label">columns</span>
        </div>
        <div class="stat-card">
          <span class="stat-card__val">{schemaIndexes.length}</span>
          <span class="stat-card__label">indexes</span>
        </div>
        <div class="stat-card">
          <span class="stat-card__val">{schemaForeignKeys.length}</span>
          <span class="stat-card__label">foreign keys</span>
        </div>
        <div class="stat-card">
          <span class="stat-card__val">{details.unique_constraints.length + details.check_constraints.length}</span>
          <span class="stat-card__label">constraints</span>
        </div>
        <div class="stat-card stat-card--rls" class:stat-card--rls-on={rlsEnabled}>
          <span class="stat-card__val">{rlsEnabled ? (rlsForced ? "Force ON" : "ON") : "OFF"}</span>
          <span class="stat-card__label">Row Level Security</span>
        </div>
        {#if details.comment}
          <div class="stat-card stat-card--wide">
            <span class="stat-card__label">Comment</span>
            <span class="stat-card__val stat-card__val--sm">{details.comment}</span>
          </div>
        {/if}
        {#if details.primary_key.length}
          <div class="stat-card">
            <span class="stat-card__val stat-card__val--sm mono">{details.primary_key.join(", ")}</span>
            <span class="stat-card__label">primary key</span>
          </div>
        {/if}
      </div>
    {/if}
  </div>

  <!-- ══ COLUMNS ══ -->
  <div class="schema-section">
    <div class="section-head">
      <button class="section-head__toggle" type="button" onclick={() => toggle('columns')} aria-expanded={!collapsed.columns}>
        <span class="section-head__chevron" class:rotated={collapsed.columns}>
          <svg width="12" height="12" viewBox="0 0 12 12" fill="none"><path d="M3 4.5l3 3 3-3" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/></svg>
        </span>
        <span class="section-head__title">Columns</span>
        <span class="section-head__count">{details.columns.length}</span>
      </button>
      {#if !isReadOnly}
        <div class="section-head__actions">
          <button class="section-head__add" type="button" onclick={openAddColumn} title="Add column">
            <svg width="12" height="12" viewBox="0 0 12 12" fill="none"><path d="M6 1v10M1 6h10" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>
            Add column
          </button>
        </div>
      {/if}
    </div>
    {#if !collapsed.columns}
      <div class="entity-list">
        {#each details.columns as col (col.name)}
          {@const isExpanded = expandedCol === col.name}
          {@const colFieldPrefix = fieldId("edit-column", col.name)}
          <div class="entity-row" class:entity-row--expanded={isExpanded}>
            <button class="entity-row__main" onclick={() => isExpanded ? closeColEdit() : openColEdit(col)}>
              <span class="entity-row__icon col-icon">
                <svg width="11" height="11" viewBox="0 0 11 11" fill="none"><rect x="0.5" y="0.5" width="10" height="10" rx="1" stroke="var(--dv-column)" stroke-width="0.9"/><path d="M0.5 3.5h10" stroke="var(--dv-column)" stroke-width="0.9"/></svg>
              </span>
              <span class="entity-row__name mono">{col.name}</span>
              <span class="entity-row__type">{col.data_type}</span>
              {#if col.is_primary_key}<span class="entity-tag entity-tag--pk">PK</span>{/if}
              {#if !col.nullable}<span class="entity-tag entity-tag--nn">NOT NULL</span>{/if}
              {#if col.default}<span class="entity-tag entity-tag--default">DEFAULT</span>{/if}
              {#if col.comment}<span class="entity-tag entity-tag--comment" title={col.comment}>note</span>{/if}
              <span class="entity-row__chevron" class:rotated={isExpanded}>
                <svg width="10" height="10" viewBox="0 0 10 10" fill="none"><path d="M2.5 4l2.5 2.5 2.5-2.5" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"/></svg>
              </span>
            </button>

            {#if isExpanded}
              <div class="entity-editor">
                <div class="editor-grid">
                  <div class="editor-field">
                    <label class="editor-label" for={`${colFieldPrefix}-name`}>Name</label>
                    <input id={`${colFieldPrefix}-name`} class="editor-input mono" type="text" bind:value={colForm.name} />
                  </div>
                  <div class="editor-field">
                    <label class="editor-label" for={`${colFieldPrefix}-data-type`}>Data type</label>
                    {#if columnTypes.length}
                      <select id={`${colFieldPrefix}-data-type`} class="editor-select" bind:value={colForm.data_type}>
                        {#each columnTypes as ct (ct.type)}
                          <option value={ct.type}>{ct.name}{ct.requires_extension ? ` (${ct.requires_extension})` : ""}</option>
                        {/each}
                      </select>
                    {:else}
                      <input id={`${colFieldPrefix}-data-type`} class="editor-input mono" type="text" bind:value={colForm.data_type} />
                    {/if}
                  </div>
                  <div class="editor-field">
                    <label class="editor-label" for={`${colFieldPrefix}-default`}>Default</label>
                    <input id={`${colFieldPrefix}-default`} class="editor-input mono" type="text" bind:value={colForm.default} placeholder="NULL" />
                  </div>
                  <div class="editor-field">
                    <label class="editor-label" for={`${colFieldPrefix}-comment`}>Comment</label>
                    <input id={`${colFieldPrefix}-comment`} class="editor-input" type="text" bind:value={colForm.comment} />
                  </div>
                  <div class="editor-field editor-field--check">
                    <label class="editor-check-label">
                      <input id={`${colFieldPrefix}-nullable`} type="checkbox" bind:checked={colForm.nullable} />
                      Nullable
                    </label>
                  </div>
                </div>
                <div class="editor-actions">
                  <button class="btn btn--ghost btn--sm" onclick={closeColEdit}>Cancel</button>
                  <button class="btn btn--ghost btn--sm" onclick={() => saveColumn(true)} disabled={savingCol}>Preview SQL</button>
                  <button class="btn btn--primary btn--sm" onclick={() => saveColumn(false)} disabled={savingCol}>
                    {savingCol ? "Saving…" : "Apply"}
                  </button>
                  <button class="btn btn--danger-soft btn--sm" onclick={() => dropColumn(col.name)} disabled={droppingCol === col.name}>
                    {droppingCol === col.name ? "Dropping…" : "Drop column"}
                  </button>
                </div>
              </div>
            {/if}
          </div>
        {/each}

        <!-- Add column inline form -->
        {#if expandedCol === "__new__" && addingColumn}
          {@const newColFieldPrefix = fieldId("new-column")}
          <div class="entity-add-form">
            <div class="entity-add-form__head">
              <span class="entity-add-form__title">New column</span>
              <button class="icon-btn" type="button" onclick={closeColEdit} aria-label="Close new column form">
                <svg width="13" height="13" viewBox="0 0 13 13" fill="none"><path d="M2 2l9 9M11 2L2 11" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg>
              </button>
            </div>
            <div class="editor-grid">
              <div class="editor-field">
                <label class="editor-label" for={`${newColFieldPrefix}-name`}>Name</label>
                <input id={`${newColFieldPrefix}-name`} class="editor-input mono" type="text" bind:value={colForm.name} placeholder="column_name" />
              </div>
              <div class="editor-field">
                <label class="editor-label" for={`${newColFieldPrefix}-data-type`}>Data type</label>
                {#if columnTypes.length}
                  <select id={`${newColFieldPrefix}-data-type`} class="editor-select" bind:value={colForm.data_type}>
                    {#each columnTypes as ct (ct.type)}
                      <option value={ct.type}>{ct.name}{ct.requires_extension ? ` (${ct.requires_extension})` : ""}</option>
                    {/each}
                  </select>
                {:else}
                  <input id={`${newColFieldPrefix}-data-type`} class="editor-input mono" type="text" bind:value={colForm.data_type} placeholder="text" />
                {/if}
              </div>
              <div class="editor-field">
                <label class="editor-label" for={`${newColFieldPrefix}-default`}>Default</label>
                <input id={`${newColFieldPrefix}-default`} class="editor-input mono" type="text" bind:value={colForm.default} placeholder="NULL" />
              </div>
              <div class="editor-field">
                <label class="editor-label" for={`${newColFieldPrefix}-comment`}>Comment</label>
                <input id={`${newColFieldPrefix}-comment`} class="editor-input" type="text" bind:value={colForm.comment} />
              </div>
              <div class="editor-field editor-field--check">
                <label class="editor-check-label">
                  <input type="checkbox" bind:checked={colForm.nullable} />
                  Nullable
                </label>
              </div>
            </div>
            <div class="editor-actions">
              <button class="btn btn--ghost btn--sm" onclick={closeColEdit}>Cancel</button>
              <button class="btn btn--ghost btn--sm" onclick={() => saveColumn(true)} disabled={savingCol}>Preview SQL</button>
              <button class="btn btn--primary btn--sm" onclick={() => saveColumn(false)} disabled={savingCol}>
                {savingCol ? "Adding…" : "Add column"}
              </button>
            </div>
          </div>
        {/if}
      </div>
    {/if}
  </div>

  <!-- ══ CONSTRAINTS ══ -->
  <div class="schema-section">
    <div class="section-head">
      <button class="section-head__toggle" type="button" onclick={() => toggle('constraints')} aria-expanded={!collapsed.constraints}>
        <span class="section-head__chevron" class:rotated={collapsed.constraints}>
          <svg width="12" height="12" viewBox="0 0 12 12" fill="none"><path d="M3 4.5l3 3 3-3" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/></svg>
        </span>
        <span class="section-head__title">Constraints</span>
        <span class="section-head__count">{details.unique_constraints.length + details.check_constraints.length}</span>
      </button>
      {#if !isReadOnly}
        <div class="section-head__actions">
          <button class="section-head__add" type="button" onclick={() => openAddConstraint('unique')}>+ Unique</button>
          <button class="section-head__add" type="button" onclick={() => openAddConstraint('check')}>+ Check</button>
        </div>
      {/if}
    </div>
    {#if !collapsed.constraints}
      <div class="entity-list">
        {#if details.primary_key.length}
          <div class="entity-row">
            <div class="entity-row__main entity-row__main--static">
              <span class="entity-tag entity-tag--pk">PK</span>
              <span class="entity-row__name mono">{details.primary_key.join(", ")}</span>
              <span class="entity-row__type">PRIMARY KEY</span>
            </div>
          </div>
        {/if}
        {#each details.unique_constraints as uc (uc.name)}
          <div class="entity-row">
            <div class="entity-row__main">
              <span class="entity-tag entity-tag--unique">UNIQUE</span>
              <span class="entity-row__name mono">{uc.name}</span>
              <span class="entity-row__type mono">{uc.columns.join(", ")}</span>
              {#if !isReadOnly}
                <button class="entity-row__drop" onclick={() => dropConstraint(uc.name)} title="Drop">
                  <svg width="11" height="11" viewBox="0 0 11 11" fill="none"><path d="M2 3h7l-.6 5a1 1 0 0 1-1 .9H3.6a1 1 0 0 1-1-.9L2 3z" stroke="currentColor" stroke-width="0.9"/><path d="M1 3h9M4 3V2h3v1" stroke="currentColor" stroke-width="0.9" stroke-linecap="round"/></svg>
                </button>
              {/if}
            </div>
          </div>
        {/each}
        {#each details.check_constraints as cc (cc.name)}
          <div class="entity-row">
            <div class="entity-row__main">
              <span class="entity-tag entity-tag--check">CHECK</span>
              <span class="entity-row__name mono">{cc.name}</span>
              <span class="entity-row__type mono">{cc.expression}</span>
              {#if !isReadOnly}
                <button class="entity-row__drop" onclick={() => dropConstraint(cc.name)} title="Drop">
                  <svg width="11" height="11" viewBox="0 0 11 11" fill="none"><path d="M2 3h7l-.6 5a1 1 0 0 1-1 .9H3.6a1 1 0 0 1-1-.9L2 3z" stroke="currentColor" stroke-width="0.9"/><path d="M1 3h9M4 3V2h3v1" stroke="currentColor" stroke-width="0.9" stroke-linecap="round"/></svg>
                </button>
              {/if}
            </div>
          </div>
        {/each}

        {#if addingConstraint}
          {@const constraintFieldPrefix = fieldId("new-constraint", addingConstraint)}
          <div class="entity-add-form">
            <div class="entity-add-form__head">
              <span class="entity-add-form__title">New {addingConstraint} constraint</span>
              <button class="icon-btn" type="button" onclick={closeAddConstraint} aria-label="Close new constraint form">
                <svg width="13" height="13" viewBox="0 0 13 13" fill="none"><path d="M2 2l9 9M11 2L2 11" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg>
              </button>
            </div>
            <div class="editor-grid">
              <div class="editor-field">
                <label class="editor-label" for={`${constraintFieldPrefix}-name`}>Constraint name</label>
                <input id={`${constraintFieldPrefix}-name`} class="editor-input mono" type="text" bind:value={constraintForm.name} placeholder="constraint_name" />
              </div>
              {#if addingConstraint === 'unique'}
                <div class="editor-field">
                  <label class="editor-label" for={`${constraintFieldPrefix}-columns`}>Columns (comma-separated)</label>
                  <input id={`${constraintFieldPrefix}-columns`} class="editor-input mono" type="text" bind:value={constraintForm.columns} placeholder="col1, col2" />
                </div>
              {:else}
                <div class="editor-field">
                  <label class="editor-label" for={`${constraintFieldPrefix}-column`}>Column</label>
                  <select id={`${constraintFieldPrefix}-column`} class="editor-select" bind:value={constraintForm.column}>
                    {#each details.columns as c (c.name)}<option value={c.name}>{c.name}</option>{/each}
                  </select>
                </div>
                <div class="editor-field">
                  <label class="editor-label" for={`${constraintFieldPrefix}-operator`}>Operator</label>
                  <select id={`${constraintFieldPrefix}-operator`} class="editor-select" bind:value={constraintForm.operator}>
                    {#each ['>', '>=', '<', '<=', '=', '!=', 'IS NOT NULL', 'IS NULL'] as op (op)}<option value={op}>{op}</option>{/each}
                  </select>
                </div>
                {#if !['IS NOT NULL', 'IS NULL'].includes(constraintForm.operator)}
                  <div class="editor-field">
                    <label class="editor-label" for={`${constraintFieldPrefix}-value`}>Value</label>
                    <input id={`${constraintFieldPrefix}-value`} class="editor-input mono" type="text" bind:value={constraintForm.value} />
                  </div>
                {/if}
              {/if}
            </div>
            <div class="editor-actions">
              <button class="btn btn--ghost btn--sm" onclick={closeAddConstraint}>Cancel</button>
              <button class="btn btn--ghost btn--sm" onclick={() => saveConstraint(true)} disabled={savingConstraint}>Preview SQL</button>
              <button class="btn btn--primary btn--sm" onclick={() => saveConstraint(false)} disabled={savingConstraint}>
                {savingConstraint ? "Adding…" : "Add constraint"}
              </button>
            </div>
          </div>
        {/if}

        {#if !details.unique_constraints.length && !details.check_constraints.length && !addingConstraint}
          <div class="empty-section">No constraints defined</div>
        {/if}
      </div>
    {/if}
  </div>

  <!-- ══ INDEXES ══ -->
  <div class="schema-section">
    <div class="section-head">
      <button class="section-head__toggle" type="button" onclick={() => toggle('indexes')} aria-expanded={!collapsed.indexes}>
        <span class="section-head__chevron" class:rotated={collapsed.indexes}>
          <svg width="12" height="12" viewBox="0 0 12 12" fill="none"><path d="M3 4.5l3 3 3-3" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/></svg>
        </span>
        <span class="section-head__title">Indexes</span>
        <span class="section-head__count">{schemaIndexes.length}</span>
      </button>
      {#if !isReadOnly}
        <div class="section-head__actions">
          <button class="section-head__add" type="button" onclick={openAddIndex}>
            <svg width="12" height="12" viewBox="0 0 12 12" fill="none"><path d="M6 1v10M1 6h10" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>
            Add index
          </button>
        </div>
      {/if}
    </div>
    {#if !collapsed.indexes}
      <div class="entity-list">
        {#each schemaIndexes as idx (idx.name)}
          <div class="entity-row">
            <div class="entity-row__main">
              <span class="entity-row__icon">
                <svg width="11" height="11" viewBox="0 0 11 11" fill="none"><path d="M1 2.5h9M1 5.5h6M1 8.5h3" stroke="var(--dv-index)" stroke-width="1.1" stroke-linecap="round"/></svg>
              </span>
              <span class="entity-row__name mono">{idx.name}</span>
              <span class="entity-row__type mono">{idx.columns.join(", ")}</span>
              {#if idx.unique}<span class="entity-tag entity-tag--unique">UNIQUE</span>{/if}
              <span class="entity-tag">{idx.method.toUpperCase()}</span>
              {#if idx.partial}<span class="entity-tag entity-tag--check" title={idx.predicate ?? ""}>PARTIAL</span>{/if}
              {#if !isReadOnly}
                <button class="entity-row__drop" onclick={() => dropIndex(idx.name)} title="Drop index">
                  <svg width="11" height="11" viewBox="0 0 11 11" fill="none"><path d="M2 3h7l-.6 5a1 1 0 0 1-1 .9H3.6a1 1 0 0 1-1-.9L2 3z" stroke="currentColor" stroke-width="0.9"/><path d="M1 3h9M4 3V2h3v1" stroke="currentColor" stroke-width="0.9" stroke-linecap="round"/></svg>
                </button>
              {/if}
            </div>
          </div>
        {/each}

        {#if addingIndex}
          {@const indexFieldPrefix = fieldId("new-index")}
          <div class="entity-add-form">
            <div class="entity-add-form__head">
              <span class="entity-add-form__title">New index</span>
              <button class="icon-btn" type="button" onclick={closeAddIndex} aria-label="Close new index form">
                <svg width="13" height="13" viewBox="0 0 13 13" fill="none"><path d="M2 2l9 9M11 2L2 11" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg>
              </button>
            </div>
            <div class="editor-grid">
              <div class="editor-field">
                <label class="editor-label" for={`${indexFieldPrefix}-name`}>Index name</label>
                <input id={`${indexFieldPrefix}-name`} class="editor-input mono" type="text" bind:value={idxForm.name} placeholder="idx_table_column" />
              </div>
              <div class="editor-field">
                <label class="editor-label" for={`${indexFieldPrefix}-columns`}>Columns (comma-separated)</label>
                <input id={`${indexFieldPrefix}-columns`} class="editor-input mono" type="text" bind:value={idxForm.columns} placeholder="col1, col2" />
              </div>
              <div class="editor-field">
                <label class="editor-label" for={`${indexFieldPrefix}-method`}>Method</label>
                {#if indexMethods.length}
                  <select id={`${indexFieldPrefix}-method`} class="editor-select" bind:value={idxForm.method}>
                    {#each indexMethods as m (m.method)}<option value={m.method}>{m.method.toUpperCase()}{m.requires_extension ? ` (${m.requires_extension})` : ""}</option>{/each}
                  </select>
                {:else}
                  <select id={`${indexFieldPrefix}-method`} class="editor-select" bind:value={idxForm.method}>
                    {#each ['btree','hash','gin','gist','spgist','brin','hnsw','ivfflat'] as m (m)}<option value={m}>{m.toUpperCase()}</option>{/each}
                  </select>
                {/if}
              </div>
              <div class="editor-field">
                <label class="editor-label" for={`${indexFieldPrefix}-predicate`}>Predicate (partial index, optional)</label>
                <input id={`${indexFieldPrefix}-predicate`} class="editor-input mono" type="text" bind:value={idxForm.predicate} placeholder="WHERE is_active = true" />
              </div>
              <div class="editor-field editor-field--check">
                <label class="editor-check-label">
                  <input type="checkbox" bind:checked={idxForm.unique} />
                  Unique
                </label>
              </div>
            </div>
            <div class="editor-actions">
              <button class="btn btn--ghost btn--sm" onclick={closeAddIndex}>Cancel</button>
              <button class="btn btn--ghost btn--sm" onclick={() => saveIndex(true)} disabled={savingIndex}>Preview SQL</button>
              <button class="btn btn--primary btn--sm" onclick={() => saveIndex(false)} disabled={savingIndex}>
                {savingIndex ? "Creating…" : "Create index"}
              </button>
            </div>
          </div>
        {/if}

        {#if !schemaIndexes.length && !addingIndex}
          <div class="empty-section">No indexes defined</div>
        {/if}
      </div>
    {/if}
  </div>

  <!-- ══ RELATIONSHIPS ══ -->
  <div class="schema-section">
    <div class="section-head">
      <button class="section-head__toggle" type="button" onclick={() => toggle('relationships')} aria-expanded={!collapsed.relationships}>
        <span class="section-head__chevron" class:rotated={collapsed.relationships}>
          <svg width="12" height="12" viewBox="0 0 12 12" fill="none"><path d="M3 4.5l3 3 3-3" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/></svg>
        </span>
        <span class="section-head__title">Relationships</span>
        <span class="section-head__count">{schemaForeignKeys.length}</span>
      </button>
      {#if !isReadOnly}
        <div class="section-head__actions">
          <button class="section-head__add" type="button" onclick={openAddFk}>
            <svg width="12" height="12" viewBox="0 0 12 12" fill="none"><path d="M6 1v10M1 6h10" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>
            Add FK
          </button>
        </div>
      {/if}
    </div>
    {#if !collapsed.relationships}
      <div class="entity-list">
        {#each schemaForeignKeys as fk (fk.name)}
          <div class="entity-row">
            <div class="entity-row__main">
              <span class="entity-row__icon">
                <svg width="11" height="11" viewBox="0 0 11 11" fill="none"><circle cx="2.5" cy="5.5" r="1.8" stroke="var(--dv-relation)" stroke-width="0.9"/><circle cx="8.5" cy="5.5" r="1.8" stroke="var(--dv-relation)" stroke-width="0.9"/><path d="M4.3 5.5h2.4" stroke="var(--dv-relation)" stroke-width="0.9"/></svg>
              </span>
              <span class="entity-row__name mono">{fk.name}</span>
              <span class="entity-row__type">
                <span class="mono">{fk.columns.join(", ")}</span>
                <span class="fk-arrow">→</span>
                <a href="/w/{routeWorkspaceSlug}/connections/{connId}/schema/{fk.referred_table}" class="fk-ref mono">
                  {fk.referred_schema}.{fk.referred_table}({fk.referred_columns.join(", ")})
                </a>
              </span>
              <span class="entity-tag">ON DELETE {fk.on_delete}</span>
              <span class="entity-tag">ON UPDATE {fk.on_update}</span>
            </div>
          </div>
        {/each}

        {#if addingFk}
          {@const fkFieldPrefix = fieldId("new-foreign-key")}
          <div class="entity-add-form">
            <div class="entity-add-form__head">
              <span class="entity-add-form__title">New foreign key</span>
              <button class="icon-btn" type="button" onclick={closeAddFk} aria-label="Close new foreign key form">
                <svg width="13" height="13" viewBox="0 0 13 13" fill="none"><path d="M2 2l9 9M11 2L2 11" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg>
              </button>
            </div>
            <div class="editor-grid">
              <div class="editor-field">
                <label class="editor-label" for={`${fkFieldPrefix}-name`}>Constraint name</label>
                <input id={`${fkFieldPrefix}-name`} class="editor-input mono" type="text" bind:value={fkForm.name} />
              </div>
              <div class="editor-field">
                <label class="editor-label" for={`${fkFieldPrefix}-columns`}>Local columns</label>
                <input id={`${fkFieldPrefix}-columns`} class="editor-input mono" type="text" bind:value={fkForm.columns} placeholder="user_id" />
              </div>
              <div class="editor-field">
                <label class="editor-label" for={`${fkFieldPrefix}-ref-table`}>Referenced table</label>
                <input id={`${fkFieldPrefix}-ref-table`} class="editor-input mono" type="text" bind:value={fkForm.ref_table} placeholder="users" />
              </div>
              <div class="editor-field">
                <label class="editor-label" for={`${fkFieldPrefix}-ref-columns`}>Referenced columns</label>
                <input id={`${fkFieldPrefix}-ref-columns`} class="editor-input mono" type="text" bind:value={fkForm.ref_columns} placeholder="id" />
              </div>
              <div class="editor-field">
                <label class="editor-label" for={`${fkFieldPrefix}-on-delete`}>On Delete</label>
                <select id={`${fkFieldPrefix}-on-delete`} class="editor-select" bind:value={fkForm.on_delete}>
                  {#each ['NO ACTION','RESTRICT','CASCADE','SET NULL','SET DEFAULT'] as a (a)}<option value={a}>{a}</option>{/each}
                </select>
              </div>
              <div class="editor-field">
                <label class="editor-label" for={`${fkFieldPrefix}-on-update`}>On Update</label>
                <select id={`${fkFieldPrefix}-on-update`} class="editor-select" bind:value={fkForm.on_update}>
                  {#each ['NO ACTION','RESTRICT','CASCADE','SET NULL','SET DEFAULT'] as a (a)}<option value={a}>{a}</option>{/each}
                </select>
              </div>
            </div>
            <div class="editor-actions">
              <button class="btn btn--ghost btn--sm" onclick={closeAddFk}>Cancel</button>
              <button class="btn btn--ghost btn--sm" onclick={() => saveFk(true)} disabled={savingFk}>Preview SQL</button>
              <button class="btn btn--primary btn--sm" onclick={() => saveFk(false)} disabled={savingFk}>
                {savingFk ? "Adding…" : "Add foreign key"}
              </button>
            </div>
          </div>
        {/if}

        {#if !schemaForeignKeys.length && !addingFk}
          <div class="empty-section">No foreign keys defined</div>
        {/if}
      </div>
    {/if}
  </div>

  <!-- ══ POLICIES ══ -->
  <div class="schema-section">
    <div class="section-head">
      <button class="section-head__toggle" type="button" onclick={() => toggle('policies')} aria-expanded={!collapsed.policies}>
        <span class="section-head__chevron" class:rotated={collapsed.policies}>
          <svg width="12" height="12" viewBox="0 0 12 12" fill="none"><path d="M3 4.5l3 3 3-3" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/></svg>
        </span>
        <span class="section-head__title">Policies</span>
        <span class="section-head__count">{policiesData?.policies.length ?? 0}</span>
        <!-- RLS badges -->
        <span class="rls-badge" class:rls-badge--on={rlsEnabled}>RLS {rlsEnabled ? "ON" : "OFF"}</span>
        {#if rlsEnabled}<span class="rls-badge" class:rls-badge--on={rlsForced}>FORCE {rlsForced ? "ON" : "OFF"}</span>{/if}
      </button>
      {#if !isReadOnly}
        <div class="section-head__actions">
          <button class="section-head__add" type="button" onclick={openAddPolicy}>
            <svg width="12" height="12" viewBox="0 0 12 12" fill="none"><path d="M6 1v10M1 6h10" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>
            Add policy
          </button>
        </div>
      {/if}
    </div>
    {#if !collapsed.policies}
      <div class="entity-list">
        <!-- RLS controls -->
        {#if !isReadOnly}
          <div class="rls-controls">
            <div class="rls-control-item">
              <span class="rls-control-label">Row Level Security</span>
              <button class="toggle-btn" class:toggle-btn--on={rlsEnabled} onclick={() => toggleRls(!rlsEnabled)} disabled={togglingRls} type="button" aria-label={rlsEnabled ? "Disable row level security" : "Enable row level security"}>
                <span class="toggle-thumb"></span>
              </button>
            </div>
            {#if rlsEnabled}
              <div class="rls-control-item">
                <span class="rls-control-label">Force RLS (applies to table owner)</span>
                <button class="toggle-btn" class:toggle-btn--on={rlsForced} onclick={() => toggleForceRls(!rlsForced)} type="button" aria-label={rlsForced ? "Disable force row level security" : "Enable force row level security"}>
                  <span class="toggle-thumb"></span>
                </button>
              </div>
            {/if}
          </div>
        {/if}

        {#if policyCapabilities}
          <div class="policy-capabilities">
            <div class="capability-block">
              <span class="capability-label">Commands</span>
              <div class="capability-chips">
                {#each policyCommands as command (command)}
                  <span class="capability-chip">{command}</span>
                {/each}
              </div>
            </div>
            <div class="capability-block">
              <span class="capability-label">Modes</span>
              <div class="capability-chips">
                {#each policyModes as mode (mode)}
                  <span class="capability-chip">{mode}</span>
                {/each}
              </div>
            </div>
            <div class="capability-block">
              <span class="capability-label">Operands</span>
              <div class="capability-chips">
                {#each policyCapabilities.operand_kinds as operand (operand)}
                  <span class="capability-chip">{formatCapabilityLabel(operand)}</span>
                {/each}
              </div>
            </div>
            <div class="capability-block">
              <span class="capability-label">Operators</span>
              <div class="capability-chips">
                {#each policyCapabilities.expression_operators as operator (operator)}
                  <span class="capability-chip mono">{operator}</span>
                {/each}
              </div>
            </div>
            {#if enabledPolicyFeatures().length}
              <div class="capability-block">
                <span class="capability-label">Features</span>
                <div class="capability-chips">
                  {#each enabledPolicyFeatures() as feature (feature)}
                    <span class="capability-chip capability-chip--feature">{feature}</span>
                  {/each}
                </div>
              </div>
            {/if}
          </div>
        {/if}

        {#if loadingPolicies}
          <div class="empty-section">Loading policies…</div>
        {:else}
          {#each (policiesData?.policies ?? []) as policy (policy.name)}
            {@const isExpanded = expandedPolicy === policy.name}
            {@const policyFieldPrefix = fieldId("policy", policy.name)}
            <div class="entity-row" class:entity-row--expanded={isExpanded}>
              <button class="entity-row__main" onclick={() => isExpanded ? closeAddPolicy() : openEditPolicy(policy)}>
                <span class="entity-row__icon">
                  <svg width="11" height="11" viewBox="0 0 11 11" fill="none"><rect x="0.5" y="5" width="10" height="6" rx="1" stroke="var(--pulse)" stroke-width="0.9"/><path d="M3 5V3.5a2.5 2.5 0 0 1 5 0V5" stroke="var(--pulse)" stroke-width="0.9" stroke-linecap="round"/></svg>
                </span>
                <span class="entity-row__name mono">{policy.name}</span>
                <span class="entity-tag">{policy.command}</span>
                <span class="entity-tag entity-tag--{policy.permissive === 'PERMISSIVE' ? 'default' : 'check'}">{policy.permissive}</span>
                <span class="entity-row__type">{policy.roles.join(", ")}</span>
                <span class="entity-row__chevron" class:rotated={isExpanded}>
                  <svg width="10" height="10" viewBox="0 0 10 10" fill="none"><path d="M2.5 4l2.5 2.5 2.5-2.5" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"/></svg>
                </span>
              </button>

              {#if isExpanded}
                <div class="entity-editor">
                  <div class="editor-grid">
                    <div class="editor-field">
                      <label class="editor-label" for={`${policyFieldPrefix}-name`}>Policy name</label>
                      <input id={`${policyFieldPrefix}-name`} class="editor-input mono" type="text" bind:value={policyForm.name} />
                    </div>
                    <div class="editor-field">
                      <label class="editor-label" for={`${policyFieldPrefix}-command`}>Command</label>
                      <select id={`${policyFieldPrefix}-command`} class="editor-select" bind:value={policyForm.command}>
                        {#each policyCommands as c (c)}<option value={c}>{c}</option>{/each}
                      </select>
                    </div>
                    <div class="editor-field">
                      <label class="editor-label" for={`${policyFieldPrefix}-mode`}>Mode</label>
                      <select id={`${policyFieldPrefix}-mode`} class="editor-select" bind:value={policyForm.mode}>
                        {#each policyModes as mode (mode)}<option value={mode}>{mode}</option>{/each}
                      </select>
                    </div>
                    <div class="editor-field">
                      <label class="editor-label" for={`${policyFieldPrefix}-roles`}>Roles (comma-separated)</label>
                      <input id={`${policyFieldPrefix}-roles`} class="editor-input mono" type="text" bind:value={policyForm.roles} placeholder="authenticated, anon" />
                    </div>
                    {#if showUsing}
                      <div class="editor-field editor-field--full">
                        <div class="ast-label-row">
                          <span class="editor-label">USING expression</span>
                          {#if !usingAst}
                            <button type="button" class="ast-add-btn" onclick={() => { usingAst = makeBinary(); }}>+ Add condition</button>
                          {:else}
                            <button type="button" class="ast-add-btn ast-add-btn--clear" onclick={() => { usingAst = null; }}>✕ Clear</button>
                          {/if}
                        </div>
                        {#if usingAst}
                          {@render astNode(usingAst, (id, u) => patchUsing(id, u), details?.columns ?? [], 0)}
                        {:else}
                          <p class="editor-hint">No condition — all rows visible to this role.</p>
                        {/if}
                      </div>
                    {/if}
                    {#if showWithCheck}
                      <div class="editor-field editor-field--full">
                        <div class="ast-label-row">
                          <span class="editor-label">WITH CHECK expression</span>
                          {#if !withCheckAst}
                            <button type="button" class="ast-add-btn" onclick={() => { withCheckAst = makeBinary(); }}>+ Add condition</button>
                          {:else}
                            <button type="button" class="ast-add-btn ast-add-btn--clear" onclick={() => { withCheckAst = null; }}>✕ Clear</button>
                          {/if}
                        </div>
                        {#if withCheckAst}
                          {@render astNode(withCheckAst, (id, u) => patchCheck(id, u), details?.columns ?? [], 0)}
                        {:else}
                          <p class="editor-hint">No condition — all new/updated row shapes allowed.</p>
                        {/if}
                      </div>
                    {/if}
                  </div>
                  <div class="editor-actions">
                    <button class="btn btn--ghost btn--sm" onclick={closeAddPolicy}>Cancel</button>
                    <button class="btn btn--ghost btn--sm" onclick={() => savePolicy(true)} disabled={savingPolicy}>Preview SQL</button>
                    <button class="btn btn--primary btn--sm" onclick={() => savePolicy(false)} disabled={savingPolicy}>
                      {savingPolicy ? "Saving…" : "Apply"}
                    </button>
                    <button class="btn btn--danger-soft btn--sm" onclick={() => dropPolicy(policy.name)}>Drop policy</button>
                  </div>
                </div>
              {/if}
            </div>
          {/each}

          <!-- Add policy form -->
          {#if addingPolicy}
            {@const newPolicyFieldPrefix = fieldId("new-policy")}
            <div class="entity-add-form">
              <div class="entity-add-form__head">
                <span class="entity-add-form__title">New policy</span>
                <button class="icon-btn" type="button" onclick={closeAddPolicy} aria-label="Close new policy form">
                  <svg width="13" height="13" viewBox="0 0 13 13" fill="none"><path d="M2 2l9 9M11 2L2 11" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg>
                </button>
              </div>
              <div class="editor-grid">
                <div class="editor-field">
                  <label class="editor-label" for={`${newPolicyFieldPrefix}-name`}>Policy name</label>
                  <input id={`${newPolicyFieldPrefix}-name`} class="editor-input mono" type="text" bind:value={policyForm.name} placeholder="policy_name" />
                </div>
                <div class="editor-field">
                  <label class="editor-label" for={`${newPolicyFieldPrefix}-command`}>Command</label>
                  <select id={`${newPolicyFieldPrefix}-command`} class="editor-select" bind:value={policyForm.command}>
                    {#each policyCommands as c (c)}<option value={c}>{c}</option>{/each}
                  </select>
                </div>
                <div class="editor-field">
                  <label class="editor-label" for={`${newPolicyFieldPrefix}-mode`}>Mode</label>
                  <select id={`${newPolicyFieldPrefix}-mode`} class="editor-select" bind:value={policyForm.mode}>
                    {#each policyModes as mode (mode)}<option value={mode}>{mode}</option>{/each}
                  </select>
                </div>
                <div class="editor-field">
                  <label class="editor-label" for={`${newPolicyFieldPrefix}-roles`}>Roles (comma-separated)</label>
                  <input id={`${newPolicyFieldPrefix}-roles`} class="editor-input mono" type="text" bind:value={policyForm.roles} placeholder="authenticated" />
                </div>
                {#if showUsing}
                  <div class="editor-field editor-field--full">
                    <div class="ast-label-row">
                      <span class="editor-label">USING expression</span>
                      {#if !usingAst}
                        <button type="button" class="ast-add-btn" onclick={() => { usingAst = makeBinary(); }}>+ Add condition</button>
                      {:else}
                        <button type="button" class="ast-add-btn ast-add-btn--clear" onclick={() => { usingAst = null; }}>✕ Clear</button>
                      {/if}
                    </div>
                    {#if usingAst}
                      {@render astNode(usingAst, (id, u) => patchUsing(id, u), details?.columns ?? [], 0)}
                    {:else}
                      <p class="editor-hint">No condition — all rows visible to this role.</p>
                    {/if}
                  </div>
                {/if}
                {#if showWithCheck}
                  <div class="editor-field editor-field--full">
                    <div class="ast-label-row">
                      <span class="editor-label">WITH CHECK expression</span>
                      {#if !withCheckAst}
                        <button type="button" class="ast-add-btn" onclick={() => { withCheckAst = makeBinary(); }}>+ Add condition</button>
                      {:else}
                        <button type="button" class="ast-add-btn ast-add-btn--clear" onclick={() => { withCheckAst = null; }}>✕ Clear</button>
                      {/if}
                    </div>
                    {#if withCheckAst}
                      {@render astNode(withCheckAst, (id, u) => patchCheck(id, u), details?.columns ?? [], 0)}
                    {:else}
                      <p class="editor-hint">No condition — all new/updated row shapes allowed.</p>
                    {/if}
                  </div>
                {/if}
              </div>
              <div class="editor-actions">
                <button class="btn btn--ghost btn--sm" onclick={closeAddPolicy}>Cancel</button>
                <button class="btn btn--ghost btn--sm" onclick={() => savePolicy(true)} disabled={savingPolicy}>Preview SQL</button>
                <button class="btn btn--primary btn--sm" onclick={() => savePolicy(false)} disabled={savingPolicy}>
                  {savingPolicy ? "Creating…" : "Create policy"}
                </button>
              </div>
            </div>
          {/if}

          {#if !policiesData?.policies.length && !addingPolicy && policiesLoaded}
            <div class="empty-section">No policies defined{rlsEnabled ? "" : " — enable RLS to use policies"}</div>
          {/if}
        {/if}
      </div>
    {/if}
  </div>

  <!-- ══ ACTIVITY ══ -->
  <div class="schema-section">
    <button class="section-head" onclick={() => toggle('activity')}>
      <span class="section-head__chevron" class:rotated={collapsed.activity}>
        <svg width="12" height="12" viewBox="0 0 12 12" fill="none"><path d="M3 4.5l3 3 3-3" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/></svg>
      </span>
      <span class="section-head__title">Activity</span>
      <span class="section-head__meta">Schema history and migrations</span>
    </button>
    {#if !collapsed.activity}
      <div class="activity-body">
        <p class="activity-copy">
          Table-level activity is driven by your connection&apos;s migration timeline. Open the migration log or compare schema history to see how this table evolved over time.
        </p>
        <div class="activity-links">
          <a class="btn btn--ghost btn--sm" href="/w/{routeWorkspaceSlug}/connections/{connId}/migrations">Open migrations</a>
          <a class="btn btn--ghost btn--sm" href="/w/{routeWorkspaceSlug}/connections/{connId}/schema/history-diff">Schema history diff</a>
        </div>
      </div>
    {/if}
  </div>

  <!-- ══ PERMISSIONS ══ -->
  <div class="schema-section">
    <button class="section-head" onclick={() => toggle('permissions')}>
      <span class="section-head__chevron" class:rotated={collapsed.permissions}>
        <svg width="12" height="12" viewBox="0 0 12 12" fill="none"><path d="M3 4.5l3 3 3-3" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/></svg>
      </span>
      <span class="section-head__title">Permissions</span>
    </button>
    {#if !collapsed.permissions}
      <div class="permissions-info">
        {#if isReadOnly}
          <div class="perm-row perm-row--warn">
            <svg width="13" height="13" viewBox="0 0 13 13" fill="none"><path d="M6.5 1.5L11.5 11H1.5L6.5 1.5z" stroke="var(--warning)" stroke-width="1.1" stroke-linejoin="round"/><path d="M6.5 5v3M6.5 9.5v.5" stroke="var(--warning)" stroke-width="1.2" stroke-linecap="round"/></svg>
            <span>This connection has <strong>read-only</strong> privileges. Schema changes and data writes are disabled.</span>
          </div>
        {:else}
          <div class="perm-row perm-row--ok">
            <svg width="13" height="13" viewBox="0 0 13 13" fill="none"><circle cx="6.5" cy="6.5" r="5" stroke="var(--success)" stroke-width="1.1"/><path d="M4 6.5l1.5 1.5 3-3" stroke="var(--success)" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"/></svg>
            <span>Read and write access granted</span>
          </div>
        {/if}
        <p class="perm-note">Table-level GRANT/REVOKE management coming in a future release. Use your database client for detailed privilege management.</p>
      </div>
    {/if}
  </div>

  <!-- ══ SETTINGS ══ -->
  <div class="schema-section schema-section--settings">
    <button class="section-head" onclick={() => toggle('settings')}>
      <span class="section-head__chevron" class:rotated={collapsed.settings}>
        <svg width="12" height="12" viewBox="0 0 12 12" fill="none"><path d="M3 4.5l3 3 3-3" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/></svg>
      </span>
      <span class="section-head__title">Settings</span>
    </button>
    {#if !collapsed.settings}
      <div class="settings-body">
        <!-- Comment -->
        <div class="settings-row">
          <div class="settings-row__label">
            <span class="settings-row__title">Table comment</span>
            <span class="settings-row__desc">A description shown in schema tools and AI context</span>
          </div>
          <div class="settings-row__control">
            <input class="editor-input" type="text" bind:value={tableComment} placeholder="Describe this table…" disabled={isReadOnly} />
            {#if !isReadOnly}
              <button class="btn btn--ghost btn--sm" onclick={saveTableComment} disabled={savingComment}>
                {savingComment ? "Saving…" : "Save"}
              </button>
            {/if}
          </div>
        </div>

        <!-- Rename -->
        {#if !isReadOnly}
          <div class="settings-row">
            <div class="settings-row__label">
              <span class="settings-row__title">Rename table</span>
              <span class="settings-row__desc">Changes the table name in the database</span>
            </div>
            <div class="settings-row__control">
              {#if renamingTable}
                <input class="editor-input mono" type="text" bind:value={newTableName} placeholder={tableName} />
                <button class="btn btn--primary btn--sm" onclick={renameTable} disabled={savingRename}>
                  {savingRename ? "Renaming…" : "Rename"}
                </button>
                <button class="btn btn--ghost btn--sm" onclick={() => renamingTable = false}>Cancel</button>
              {:else}
                <button class="btn btn--ghost btn--sm" onclick={() => { renamingTable = true; newTableName = tableName; }}>
                  Rename table
                </button>
              {/if}
            </div>
          </div>

          <!-- Danger zone -->
          <div class="danger-zone">
            <div class="danger-zone__head">Danger zone</div>
            <div class="settings-row">
              <div class="settings-row__label">
                <span class="settings-row__title">Drop table</span>
                <span class="settings-row__desc">Permanently deletes this table and all its data. Cannot be undone.</span>
              </div>
              <div class="settings-row__control">
                <button class="btn btn--danger btn--sm" onclick={dropTable} disabled={droppingTable}>
                  {droppingTable ? "Dropping…" : "Drop table"}
                </button>
              </div>
            </div>
          </div>
        {/if}
      </div>
    {/if}
  </div>

</div>
{/if}

<!-- ══ SQL PREVIEW MODAL ══ -->
{#if sqlPreview}
  <div class="modal-backdrop" role="presentation" tabindex="-1"
    onclick={closeSqlPreview}
    onkeydown={(e) => e.key === "Escape" && closeSqlPreview()}>
    <div class="modal" role="dialog" aria-modal="true" tabindex="-1"
      onclick={(e) => e.stopPropagation()}
      onkeydown={(e) => e.stopPropagation()}>
      <div class="modal__header">
        <h2 class="modal__title">SQL Preview — {sqlPreviewLabel}</h2>
        <button class="icon-btn" onclick={closeSqlPreview} type="button" aria-label="Close">
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none"><path d="M3 3l10 10M13 3L3 13" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>
        </button>
      </div>
      <div class="modal__body">
        {#if sqlPreview.error}
          <div class="sql-preview-error">{sqlPreview.error}</div>
        {:else}
          {#each sqlPreview.sql as stmt (stmt)}
            <pre class="sql-preview-block">{stmt}</pre>
          {/each}
        {/if}
        {#if sqlPreview.extensions_required?.length}
          <div class="sql-preview-warn">
            <strong>Extensions required:</strong> {sqlPreview.extensions_required.join(", ")}
          </div>
        {/if}
        {#if sqlPreview.requires_confirmation}
          <div class="sql-preview-warn">This operation requires confirmation before applying.</div>
        {/if}
      </div>
      <div class="modal__footer">
        <button class="btn btn--ghost" onclick={closeSqlPreview}>Cancel</button>
        {#if !sqlPreview.error}
          <button class="btn btn--primary" onclick={applySqlPreview}>Apply to database</button>
        {/if}
      </div>
    </div>
  </div>
{/if}

<style>
  .schema-loading, .schema-empty {
    display: flex; flex-direction: column; align-items: center; justify-content: center;
    gap: 0.75rem; padding: 4rem 2rem; color: var(--text-muted); font-size: 0.875rem;
  }
  .schema-loading__spinner {
    width: 24px; height: 24px; border-radius: 50%;
    border: 2px solid var(--border); border-top-color: var(--brand);
    animation: spin 0.7s linear infinite;
  }
  @keyframes spin { to { transform: rotate(360deg); } }

  .schema-doc {
    display: flex; flex-direction: column;
    padding: 0 0 4rem;
  }

  /* ── Section ── */
  .schema-section {
    border-bottom: 1px solid var(--border);
  }

  .schema-section--settings {
    border-bottom: none;
  }

  .schema-section > .section-head {
    display: flex; align-items: center; gap: 0.625rem;
    width: 100%;
    padding: 0.875rem 1.25rem;
    transition: background 0.1s;
  }

  button.section-head,
  .section-head__toggle {
    background: none; border: none; cursor: pointer;
    text-align: left; font-family: var(--font-sans);
    color: var(--text-primary);
  }

  .section-head__toggle {
    display: flex; align-items: center; gap: 0.625rem;
    flex: 1; min-width: 0; padding: 0;
  }

  .schema-section > .section-head:hover { background: var(--surface-subtle); }

  .section-head__chevron {
    display: flex; align-items: center; color: var(--text-muted);
    transition: transform 0.2s; flex-shrink: 0;
  }
  .section-head__chevron.rotated { transform: rotate(-90deg); }

  .section-head__title {
    font-size: 0.875rem; font-weight: 600; color: var(--text-primary);
  }

  .section-head__count {
    font-size: 0.6875rem; font-weight: 700;
    background: var(--surface-subtle); border: 1px solid var(--border);
    border-radius: 999px; padding: 1px 7px; color: var(--text-muted);
  }

  .section-head__meta {
    font-size: 0.75rem; color: var(--text-muted); margin-left: auto;
  }

  .section-head__actions {
    display: flex; align-items: center; gap: 0.25rem; flex-shrink: 0;
  }

  .section-head__add {
    display: inline-flex; align-items: center; gap: 4px;
    padding: 2px 8px;
    font-size: 0.75rem; font-weight: 500; color: var(--brand);
    background: var(--brand-subtle); border: 1px solid var(--brand-border);
    border-radius: 999px; cursor: pointer;
    font-family: var(--font-sans);
    transition: all 0.12s;
  }
  .section-head__add:hover { background: color-mix(in oklab, var(--brand) 15%, transparent); }

  /* ── Overview grid ── */
  .overview-grid {
    display: grid; grid-template-columns: repeat(auto-fill, minmax(140px, 1fr));
    gap: 0.625rem; padding: 0.875rem 1.25rem 1.25rem;
  }

  .stat-card {
    background: var(--surface-subtle); border: 1px solid var(--border);
    border-radius: var(--radius-md); padding: 0.75rem;
    display: flex; flex-direction: column; gap: 3px;
  }

  .stat-card--wide { grid-column: span 2; }

  .stat-card--rls { border-color: var(--border); }
  .stat-card--rls-on { border-color: var(--success-border); background: color-mix(in oklab, var(--success) 5%, var(--surface-subtle)); }

  .stat-card__val {
    font-family: var(--font-mono); font-size: 1.0625rem; font-weight: 700;
    color: var(--text-primary); line-height: 1;
  }
  .stat-card__val--sm { font-size: 0.8125rem; }

  .stat-card__label {
    font-size: 0.6875rem; color: var(--text-muted);
    text-transform: uppercase; letter-spacing: 0.05em; font-weight: 600;
  }

  /* ── Entity list ── */
  .entity-list { display: flex; flex-direction: column; }

  .entity-row {
    border-top: 1px solid var(--border);
  }

  .entity-row--expanded { background: color-mix(in oklab, var(--brand) 3%, var(--surface)); }

  .entity-row__main {
    display: flex; align-items: center; gap: 0.5rem;
    padding: 0.625rem 1.25rem;
    width: 100%; background: none; border: none;
    text-align: left; font-family: var(--font-sans);
    cursor: pointer; transition: background 0.1s;
  }

  .entity-row__main:hover { background: var(--surface-subtle); }
  .entity-row__main--static { cursor: default; }
  .entity-row__main--static:hover { background: none; }

  .entity-row__icon { display: flex; align-items: center; flex-shrink: 0; }

  .entity-row__name {
    font-family: var(--font-mono); font-size: 0.8125rem; font-weight: 600;
    color: var(--text-primary); white-space: nowrap;
  }

  .entity-row__type {
    font-size: 0.75rem; color: var(--text-muted); font-family: var(--font-mono);
    white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
    flex: 1; display: flex; align-items: center; gap: 4px;
  }

  .entity-row__chevron {
    display: flex; align-items: center; color: var(--text-muted);
    transition: transform 0.2s; flex-shrink: 0; margin-left: auto;
  }
  .entity-row__chevron.rotated { transform: rotate(180deg); }

  .entity-row__drop {
    display: flex; align-items: center; justify-content: center;
    width: 22px; height: 22px; border-radius: 4px;
    background: none; border: none; cursor: pointer;
    color: var(--text-muted); opacity: 0; flex-shrink: 0;
    transition: opacity 0.1s, color 0.1s, background 0.1s;
    margin-left: auto;
  }
  .entity-row__main:hover .entity-row__drop { opacity: 1; }
  .entity-row__drop:hover { color: var(--error); background: var(--error-subtle); }

  /* Entity tags */
  .entity-tag {
    display: inline-flex; align-items: center;
    padding: 1px 5px; border-radius: 3px;
    font-size: 0.5625rem; font-weight: 700;
    text-transform: uppercase; letter-spacing: 0.05em;
    background: var(--surface-subtle); border: 1px solid var(--border);
    color: var(--text-muted); white-space: nowrap; flex-shrink: 0;
  }
  .entity-tag--pk { background: var(--warning-subtle); color: var(--warning); border-color: var(--warning-border); }
  .entity-tag--nn { background: var(--surface-subtle); color: var(--text-secondary); }
  .entity-tag--unique { background: var(--brand-subtle); color: var(--brand); border-color: var(--brand-border); }
  .entity-tag--check { background: color-mix(in oklab, var(--info) 10%, transparent); color: var(--info); border-color: var(--info-border); }
  .entity-tag--default { background: color-mix(in oklab, var(--success) 8%, transparent); color: var(--success); border-color: var(--success-border); }
  .entity-tag--comment { background: var(--pulse-subtle); color: var(--pulse); border-color: var(--pulse-border); }

  /* FK arrow */
  .fk-arrow { color: var(--text-muted); font-family: var(--font-sans); }
  .fk-ref { color: var(--brand); text-decoration: none; font-family: var(--font-mono); }
  .fk-ref:hover { text-decoration: underline; }

  /* ── Inline editor ── */
  .entity-editor, .entity-add-form {
    padding: 1rem 1.25rem 1.25rem;
    background: var(--surface-subtle);
    border-top: 1px solid var(--border);
  }

  .entity-add-form__head {
    display: flex; align-items: center; justify-content: space-between;
    margin-bottom: 0.875rem;
  }

  .entity-add-form__title {
    font-size: 0.8125rem; font-weight: 600; color: var(--text-primary);
  }

  .editor-grid {
    display: grid; grid-template-columns: repeat(auto-fill, minmax(200px, 1fr));
    gap: 0.75rem; margin-bottom: 1rem;
  }

  .editor-field { display: flex; flex-direction: column; gap: 4px; }
  .editor-field--full { grid-column: 1 / -1; }
  .editor-field--check { justify-content: flex-end; }

  .editor-label {
    font-size: 0.6875rem; font-weight: 600;
    color: var(--text-muted); text-transform: uppercase; letter-spacing: 0.04em;
  }

  .editor-input {
    padding: 0.4375rem 0.625rem;
    font-family: var(--font-sans); font-size: 0.8125rem;
    color: var(--text-primary); background: var(--surface);
    border: 1px solid var(--border); border-radius: var(--radius-sm);
    outline: none; transition: border-color 0.15s;
    width: 100%;
  }
  .editor-input.mono { font-family: var(--font-mono); }
  .editor-input:focus { border-color: var(--brand); }
  .editor-input::placeholder { color: var(--text-muted); font-style: italic; }

  .editor-select {
    padding: 0.4375rem 0.625rem;
    font-family: var(--font-sans); font-size: 0.8125rem;
    color: var(--text-primary); background: var(--surface);
    border: 1px solid var(--border); border-radius: var(--radius-sm);
    outline: none; cursor: pointer;
    width: 100%;
  }
  .editor-select:focus { border-color: var(--brand); }

  .editor-check-label {
    display: flex; align-items: center; gap: 6px;
    font-size: 0.8125rem; color: var(--text-secondary); cursor: pointer;
    padding: 0.4375rem 0;
  }
  .editor-check-label input { accent-color: var(--brand); }

  .editor-hint {
    font-size: 0.6875rem; color: var(--text-muted); margin: 2px 0 0; line-height: 1.4;
  }

  .editor-actions {
    display: flex; gap: 0.5rem; flex-wrap: wrap;
  }

  .empty-section {
    padding: 1.25rem; text-align: center;
    font-size: 0.8125rem; color: var(--text-muted);
    font-style: italic;
  }

  /* ── RLS controls ── */
  .rls-controls {
    padding: 0.75rem 1.25rem;
    display: flex; flex-direction: column; gap: 0.5rem;
    background: var(--surface-subtle); border-top: 1px solid var(--border);
  }

  .rls-control-item {
    display: flex; align-items: center; justify-content: space-between; gap: 1rem;
  }

  .rls-control-label {
    font-size: 0.8125rem; color: var(--text-secondary);
  }

  .toggle-btn {
    width: 38px; height: 20px; border-radius: 999px;
    background: var(--border-strong); border: none; cursor: pointer;
    position: relative; transition: background 0.2s; flex-shrink: 0;
  }
  .toggle-btn--on { background: var(--brand); }

  .toggle-thumb {
    display: block; width: 14px; height: 14px; border-radius: 50%;
    background: white; position: absolute; top: 3px; left: 3px;
    transition: transform 0.2s; box-shadow: 0 1px 3px rgba(0,0,0,0.2);
  }
  .toggle-btn--on .toggle-thumb { transform: translateX(18px); }

  .rls-badge {
    display: inline-flex; align-items: center;
    padding: 1px 6px; border-radius: 999px;
    font-size: 0.5625rem; font-weight: 700;
    text-transform: uppercase; letter-spacing: 0.06em;
    background: var(--surface-subtle); border: 1px solid var(--border);
    color: var(--text-muted); flex-shrink: 0;
  }
  .rls-badge--on { background: var(--success-subtle); border-color: var(--success-border); color: var(--success); }

  .policy-capabilities {
    padding: 0.875rem 1.25rem;
    display: grid;
    gap: 0.75rem;
    background: color-mix(in oklab, var(--brand) 2%, var(--surface-subtle));
    border-top: 1px solid var(--border);
  }

  .capability-block {
    display: flex;
    flex-direction: column;
    gap: 0.375rem;
  }

  .capability-label {
    font-size: 0.6875rem;
    font-weight: 700;
    color: var(--text-muted);
    text-transform: uppercase;
    letter-spacing: 0.05em;
  }

  .capability-chips {
    display: flex;
    flex-wrap: wrap;
    gap: 0.375rem;
  }

  .capability-chip {
    display: inline-flex;
    align-items: center;
    padding: 0.1875rem 0.5rem;
    border-radius: 999px;
    border: 1px solid var(--border);
    background: var(--surface);
    color: var(--text-secondary);
    font-size: 0.75rem;
    line-height: 1;
  }

  .capability-chip--feature {
    border-color: var(--brand-border);
    background: var(--brand-subtle);
    color: var(--brand);
  }

  /* ── AST builder ── */
  .ast-label-row {
    display: flex; align-items: center; justify-content: space-between;
    gap: 0.5rem; margin-bottom: 0.5rem;
  }
  .ast-add-btn {
    font-size: 0.6875rem; font-weight: 600; color: var(--brand);
    background: var(--brand-subtle); border: 1px solid var(--brand-border);
    border-radius: 999px; padding: 2px 8px; cursor: pointer;
    font-family: var(--font-sans); transition: all 0.12s;
  }
  .ast-add-btn:hover { background: color-mix(in oklab, var(--brand) 15%, transparent); }
  .ast-add-btn--clear { color: var(--error); background: var(--error-subtle); border-color: var(--error-border); }
  .ast-node {
    border: 1px solid var(--border); border-radius: var(--radius-md);
    padding: 0.625rem; background: var(--surface); display: flex; flex-direction: column; gap: 0.5rem;
  }
  .ast-node--deep {
    border-color: var(--brand-border);
    background: color-mix(in oklab, var(--brand) 3%, var(--surface));
  }
  .ast-operand { display: flex; align-items: center; gap: 0.5rem; flex-wrap: wrap; }
  .ast-binary { display: flex; flex-direction: column; gap: 0.5rem; }
  .ast-binary__left, .ast-binary__right { flex: 1; }
  .ast-unary { display: flex; align-items: flex-start; gap: 0.5rem; }
  .ast-not-label {
    font-size: 0.6875rem; font-weight: 700; text-transform: uppercase;
    letter-spacing: 0.06em; color: var(--pulse); background: var(--pulse-subtle);
    border: 1px solid var(--pulse-border); border-radius: 3px;
    padding: 2px 6px; flex-shrink: 0; margin-top: 10px;
  }
  .ast-in-list { display: flex; flex-direction: column; gap: 0.375rem; }
  .ast-select {
    padding: 0.3125rem 0.5rem; font-family: var(--font-sans); font-size: 0.75rem;
    color: var(--text-primary); background: var(--surface);
    border: 1px solid var(--border); border-radius: var(--radius-sm);
    outline: none; cursor: pointer;
  }
  .ast-select:focus { border-color: var(--brand); }
  .ast-select--op { font-weight: 700; color: var(--brand); min-width: 80px; }
  .ast-select--kind { min-width: 130px; }
  .ast-select--col { flex: 1; font-family: var(--font-mono); }
  .ast-input {
    padding: 0.3125rem 0.5rem; font-family: var(--font-mono); font-size: 0.75rem;
    color: var(--text-primary); background: var(--surface);
    border: 1px solid var(--border); border-radius: var(--radius-sm);
    outline: none; flex: 1; min-width: 100px;
  }
  .ast-input:focus { border-color: var(--brand); }
  .ast-node-actions { display: flex; gap: 0.25rem; flex-wrap: wrap; }
  .ast-action-btn {
    font-size: 0.625rem; font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em;
    padding: 2px 7px; border-radius: 999px; border: 1px solid var(--border);
    background: var(--surface-subtle); color: var(--text-muted); cursor: pointer;
    font-family: var(--font-sans); transition: all 0.12s;
  }
  .ast-action-btn:hover { border-color: var(--brand); color: var(--brand); background: var(--brand-subtle); }
  .ast-action-btn--remove { color: var(--error); border-color: var(--error-border); background: var(--error-subtle); }
  .ast-action-btn--remove:hover { background: color-mix(in oklab, var(--error) 15%, transparent); }

  .activity-body {
    padding: 1rem 1.25rem;
    display: flex;
    flex-direction: column;
    gap: 0.875rem;
  }

  .activity-copy {
    margin: 0;
    font-size: 0.8125rem;
    color: var(--text-secondary);
    line-height: 1.6;
  }

  .activity-links {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
  }

  /* ── Permissions ── */
  .permissions-info {
    padding: 1rem 1.25rem; display: flex; flex-direction: column; gap: 0.75rem;
  }

  .perm-row {
    display: flex; align-items: flex-start; gap: 8px;
    padding: 0.625rem 0.875rem; border-radius: var(--radius-md);
    font-size: 0.8125rem; border: 1px solid;
  }
  .perm-row--ok { background: var(--success-subtle); border-color: var(--success-border); color: var(--text-secondary); }
  .perm-row--warn { background: var(--warning-subtle); border-color: var(--warning-border); color: var(--text-secondary); }

  .perm-note { font-size: 0.75rem; color: var(--text-muted); margin: 0; line-height: 1.5; }

  /* ── Settings ── */
  .settings-body { display: flex; flex-direction: column; gap: 0; }

  .settings-row {
    display: flex; align-items: flex-start; justify-content: space-between; gap: 1rem;
    padding: 1rem 1.25rem; border-top: 1px solid var(--border);
    flex-wrap: wrap;
  }

  .settings-row__label { display: flex; flex-direction: column; gap: 3px; flex: 1; min-width: 180px; }
  .settings-row__title { font-size: 0.875rem; font-weight: 600; color: var(--text-primary); }
  .settings-row__desc { font-size: 0.75rem; color: var(--text-muted); line-height: 1.4; }

  .settings-row__control { display: flex; align-items: center; gap: 0.5rem; flex-wrap: wrap; }

  .danger-zone {
    border-top: 1px solid var(--error-border);
    background: color-mix(in oklab, var(--error) 3%, transparent);
    margin-top: 0.5rem;
  }

  .danger-zone__head {
    padding: 0.625rem 1.25rem;
    font-size: 0.6875rem; font-weight: 700; text-transform: uppercase;
    letter-spacing: 0.07em; color: var(--error);
  }

  /* ── Buttons ── */
  .btn {
    display: inline-flex; align-items: center; gap: 5px;
    padding: 0.3125rem 0.625rem;
    font-family: var(--font-sans); font-size: 0.8125rem; font-weight: 500;
    border-radius: var(--radius-md); cursor: pointer;
    border: 1px solid transparent; white-space: nowrap; transition: all 0.12s;
  }
  .btn--primary { background: var(--brand); color: #fff; border-color: var(--brand); }
  .btn--primary:hover:not(:disabled) { background: var(--brand-hover); }
  .btn--ghost { background: var(--surface); color: var(--text-secondary); border-color: var(--border); }
  .btn--ghost:hover { border-color: var(--border-strong); color: var(--text-primary); }
  .btn--danger-soft { background: var(--error-subtle); color: var(--error); border-color: var(--error-border); }
  .btn--danger-soft:hover { background: color-mix(in oklab, var(--error) 15%, transparent); }
  .btn--danger { background: var(--error); color: #fff; border-color: var(--error); }
  .btn--danger:hover:not(:disabled) { filter: brightness(1.1); }
  .btn--sm { padding: 0.1875rem 0.5rem; font-size: 0.75rem; }
  .btn:disabled { opacity: 0.5; cursor: not-allowed; }

  .icon-btn {
    display: flex; align-items: center; justify-content: center;
    width: 26px; height: 26px;
    background: none; border: none; cursor: pointer;
    color: var(--text-muted); border-radius: var(--radius-sm); transition: all 0.12s;
  }
  .icon-btn:hover { background: var(--surface-subtle); color: var(--text-primary); }

  /* ── SQL Preview Modal ── */
  .modal-backdrop {
    position: fixed; inset: 0;
    background: rgba(0,0,0,0.4); z-index: var(--z-modal);
    display: flex; align-items: center; justify-content: center;
    padding: 1.5rem; backdrop-filter: blur(2px);
  }
  .modal {
    background: var(--surface); border: 1px solid var(--border);
    border-radius: var(--radius-xl); width: 100%; max-width: 640px;
    max-height: calc(100vh - 3rem); overflow: hidden;
    display: flex; flex-direction: column; box-shadow: var(--shadow-xl);
    animation: modal-in 0.18s ease both;
  }
  @keyframes modal-in { from { transform: scale(0.96); opacity: 0; } to { transform: scale(1); opacity: 1; } }
  .modal__header {
    display: flex; align-items: center; justify-content: space-between;
    padding: 1rem 1.25rem; border-bottom: 1px solid var(--border); flex-shrink: 0;
  }
  .modal__title { font-size: 0.9375rem; font-weight: 700; color: var(--text-primary); margin: 0; }
  .modal__body { flex: 1; overflow-y: auto; padding: 1.25rem; display: flex; flex-direction: column; gap: 0.75rem; }
  .modal__footer {
    display: flex; align-items: center; justify-content: flex-end; gap: 0.5rem;
    padding: 0.875rem 1.25rem; border-top: 1px solid var(--border);
    background: var(--surface-subtle); flex-shrink: 0;
  }
  .sql-preview-block {
    font-family: var(--font-mono); font-size: 0.8125rem;
    background: var(--surface-subtle); border: 1px solid var(--border);
    border-radius: var(--radius-md); padding: 1rem;
    overflow-x: auto; white-space: pre; line-height: 1.6;
    color: var(--text-primary); margin: 0;
  }
  .sql-preview-error {
    padding: 0.75rem; background: var(--error-subtle); border: 1px solid var(--error-border);
    border-radius: var(--radius-md); color: var(--error); font-size: 0.8125rem;
  }
  .sql-preview-warn {
    padding: 0.625rem 0.875rem; background: var(--warning-subtle);
    border: 1px solid var(--warning-border); border-radius: var(--radius-md);
    font-size: 0.8125rem; color: var(--text-secondary);
  }

  .mono { font-family: var(--font-mono); }
</style>
