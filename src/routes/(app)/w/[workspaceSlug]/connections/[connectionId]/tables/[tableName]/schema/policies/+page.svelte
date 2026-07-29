<!-- src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/tables/[tableName]/schema/policies/+page.svelte -->
<script lang="ts">
  import { getContext } from "svelte";
  import { createCalyphantApi } from "$lib/api";
  import { readAccessToken } from "$lib/utils/auth-cookies";
  import { toast } from "$lib/stores/toast.svelte";
  import type {
    SchemaPolicyCapabilitiesResponse,
    SchemaPolicyDefinition,
    SchemaPolicyDetail,
    SchemaPolicyExpression,
    SchemaRlsStatus,
  } from "$lib/api";
  import Modal from "$lib/components/ui/Modal.svelte";
  import {
    createSchemaMutationFlow,
    handleSchemaMutationFailure,
  } from "$lib/stores/schema-mutation.svelte";
  import SchemaSaveMigrationHost from "$lib/components/migrations/SchemaSaveMigrationHost.svelte";
  import { fieldId, policyExpressionToText } from "../shared";
  import { SCHEMA_TABLE_CONTEXT_KEY, type SchemaTableContext } from "../context";

  const ctx = getContext<SchemaTableContext>(SCHEMA_TABLE_CONTEXT_KEY);

  const api = createCalyphantApi({
    getAccessToken: () => readAccessToken(),
  });

  const mutation = createSchemaMutationFlow();

  const details = $derived(ctx.details);

  // ── AST builder types ──
  type OperandKind =
    "column" | "literal" | "auth_uid" | "auth_jwt_claim" | "current_user" | "current_role";
  type ExprOperator =
    "AND" | "OR" | "NOT" | "=" | "!=" | ">" | ">=" | "<" | "<=" | "IS NULL" | "IS NOT NULL" | "IN";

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

  // ── Policy capabilities (fetched once) ──
  let policyCapabilities = $state<SchemaPolicyCapabilitiesResponse | null>(null);
  let policyCapabilitiesLoaded = $state(false);

  const defaultPolicyCommands = ["SELECT", "INSERT", "UPDATE", "DELETE", "ALL"];
  const defaultPolicyModes = ["PERMISSIVE", "RESTRICTIVE"];

  const policyCommands = $derived(
    policyCapabilities?.policy_commands.length
      ? policyCapabilities.policy_commands
      : defaultPolicyCommands
  );
  const policyModes = $derived(
    policyCapabilities?.policy_modes.length ? policyCapabilities.policy_modes : defaultPolicyModes
  );

  function formatCapabilityLabel(value: string): string {
    return value.replaceAll("_", " ");
  }

  function enabledPolicyFeatures(): string[] {
    if (!policyCapabilities) return [];
    return Object.entries(policyCapabilities.features)
      .filter(([, enabled]) => enabled)
      .map(([feature]) => formatCapabilityLabel(feature));
  }

  // Policy capability discovery must happen before rendering builder options (product plan §4.6).
  async function loadPolicyCapabilities() {
    if (policyCapabilitiesLoaded) return;
    const res = await api.engine.schema.policyCapabilities();
    if (res.ok) policyCapabilities = res.data;
    policyCapabilitiesLoaded = true;
  }

  $effect(() => {
    loadPolicyCapabilities();
  });

  // ── Policies list ──
  let policiesData = $state<{ rls: SchemaRlsStatus; policies: SchemaPolicyDetail[] } | null>(null);
  let loadingPolicies = $state(false);
  let policiesLoaded = $state(false);
  const rlsEnabled = $derived(policiesData?.rls.enabled ?? details?.rls?.enabled ?? false);
  const rlsForced = $derived(policiesData?.rls.forced ?? details?.rls?.forced ?? false);

  async function loadPolicies() {
    if (policiesLoaded || !ctx.connId || !ctx.tableName) return;
    loadingPolicies = true;
    try {
      const res = await api.engine.schema.policies(ctx.connId, ctx.tableName, {
        schema_name: ctx.schemaName,
      });
      if (res.ok) {
        policiesData = { rls: res.data.rls, policies: res.data.policies };
        policiesLoaded = true;
      }
    } finally {
      loadingPolicies = false;
    }
  }

  $effect(() => {
    if (ctx.connId && ctx.tableName) {
      void ctx.schemaName;
      policiesLoaded = false;
      loadPolicies();
    }
  });

  function policyGroups(): Array<{ command: string; policies: SchemaPolicyDetail[] }> {
    return policyCommands.map((command) => ({
      command,
      policies: (policiesData?.policies ?? []).filter((policy) => policy.command === command),
    }));
  }

  // ── RLS controls ──
  let togglingRls = $state(false);
  let schemaInlineMigrationLabel = $state("");

  async function toggleRls(
    enable: boolean,
    mode: "preview" | "apply" | "migration" = "apply",
    migrationLabel?: string | null,
    confirmTokenValue?: string | null
  ) {
    togglingRls = true;
    try {
      const body = {
        schema_name: ctx.schemaName,
        confirmed: mode === "apply" && !!confirmTokenValue ? true : undefined,
        confirm_token: confirmTokenValue ?? undefined,
        ...mutation.mutationOptions(mode, migrationLabel),
      };
      const res = enable
        ? await api.engine.schema.enableRls(ctx.connId, ctx.tableName, body)
        : await api.engine.schema.disableRls(ctx.connId, ctx.tableName, body);
      if (!res.ok) {
        handleSchemaMutationFailure(api.engine.schema, res, () =>
          toggleRls(enable, "migration", migrationLabel, confirmTokenValue)
        );
        return;
      }
      const label = enable ? "Enable RLS" : "Disable RLS";
      if (mode === "preview" || res.data.requires_confirmation) {
        mutation.showSqlPreview(
          res.data,
          label,
          () => toggleRls(enable, "apply", null, res.data.confirm_token ?? undefined),
          (saveLabel) =>
            toggleRls(enable, "migration", saveLabel, res.data.confirm_token ?? undefined)
        );
        return;
      }
      mutation.completeMutation(enable ? "RLS enabled" : "RLS disabled", label, mode, res.data);
      policiesLoaded = false;
      loadPolicies();
      ctx.refresh();
    } finally {
      togglingRls = false;
    }
  }

  function requestToggleForceRls(force: boolean) {
    if (force) {
      toggleForceRls(true, "apply");
      return;
    }
    mutation.openSchemaOperationChoice({
      title: "Disable force RLS",
      message:
        "Disabling force RLS can reduce isolation for the table owner. Preview SQL, apply now, or save this as a migration for review.",
      danger: true,
      preview: () => toggleForceRls(false, "preview"),
      apply: () => toggleForceRls(false, "apply"),
      saveMigration: (label) => toggleForceRls(false, "migration", label),
    });
  }

  async function toggleForceRls(
    force: boolean,
    mode: "preview" | "apply" | "migration" = "apply",
    migrationLabel?: string | null,
    confirmTokenValue?: string | null
  ) {
    const body = {
      schema_name: ctx.schemaName,
      confirmed: mode === "apply" && !!confirmTokenValue ? true : undefined,
      confirm_token: confirmTokenValue ?? undefined,
      ...mutation.mutationOptions(mode, migrationLabel),
    };
    const res = force
      ? await api.engine.schema.forceRls(ctx.connId, ctx.tableName, body)
      : await api.engine.schema.noForceRls(ctx.connId, ctx.tableName, body);
    if (!res.ok) {
      handleSchemaMutationFailure(api.engine.schema, res, () =>
        toggleForceRls(force, "migration", migrationLabel, confirmTokenValue)
      );
      return;
    }
    const label = force ? "Force RLS" : "No force RLS";
    if (mode === "preview" || res.data.requires_confirmation) {
      mutation.showSqlPreview(
        res.data,
        label,
        () => toggleForceRls(force, "apply", null, res.data.confirm_token ?? undefined),
        (saveLabel) =>
          toggleForceRls(force, "migration", saveLabel, res.data.confirm_token ?? undefined)
      );
      return;
    }
    mutation.completeMutation(force ? "Force RLS on" : "Force RLS off", label, mode, res.data);
    policiesLoaded = false;
    loadPolicies();
  }

  // ── Policy form + AST builder ──
  let addingPolicy = $state(false);
  let expandedPolicy = $state<string | null>(null);
  let savingPolicy = $state(false);

  interface PolicyForm {
    name: string;
    command: string;
    mode: string;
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
  let usingAst = $state<AstNode | null>(null);
  let withCheckAst = $state<AstNode | null>(null);

  const showUsing = $derived(["SELECT", "UPDATE", "DELETE", "ALL"].includes(policyForm.command));
  const showWithCheck = $derived(["INSERT", "UPDATE", "ALL"].includes(policyForm.command));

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

  function operandToBackend(node: AstNode): SchemaPolicyExpression | null {
    if (node.kind !== "operand") return null;
    if (node.operandKind === "column") return { kind: "column", value: node.column ?? "" };
    if (node.operandKind === "literal") return { kind: "literal", value: node.value ?? "" };
    if (node.operandKind === "auth_uid") return { kind: "auth_uid" };
    if (node.operandKind === "current_user") return { kind: "current_user" };
    if (node.operandKind === "current_role") return { kind: "current_role" };
    if (node.operandKind === "auth_jwt_claim")
      return { kind: "auth_jwt_claim", value: node.claim ?? "" };
    return null;
  }

  // Converts our UI AstNode into the flat SchemaPolicyExpression shape the backend expects
  // (kind, value?, operator?, operands?, left?, right? — no dedicated column/claim/expression fields)
  function astToBackend(node: AstNode): SchemaPolicyExpression | null {
    if (!node) return null;
    if (node.kind === "operand") return operandToBackend(node);
    if (node.kind === "unary" && node.operator === "NOT" && node.expression) {
      const expression = astToBackend(node.expression);
      return expression ? { kind: "unary", operator: "NOT", operands: [expression] } : null;
    }
    if (node.kind === "binary" && node.operator && node.left) {
      const left = astToBackend(node.left);
      if (!left) return null;
      if (node.operator === "IS NULL" || node.operator === "IS NOT NULL") {
        return { kind: "binary", operator: node.operator, left };
      }
      if (node.operator === "IN" && Array.isArray(node.right)) {
        const operands = node.right
          .map((child) => operandToBackend(child))
          .filter((child): child is SchemaPolicyExpression => child !== null);
        return { kind: "binary", operator: "IN", left, operands };
      }
      const rightNode = Array.isArray(node.right) ? null : node.right;
      const right = rightNode ? astToBackend(rightNode) : null;
      if (!right) return null;
      return {
        kind: "binary",
        operator: node.operator as Exclude<ExprOperator, "NOT" | "IS NULL" | "IS NOT NULL" | "IN">,
        left,
        right,
      };
    }
    return null;
  }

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
      right =
        Array.isArray(node.right) && node.right.length ? node.right : [makeOperand("literal")];
    } else if (operator === "AND" || operator === "OR") {
      right =
        !Array.isArray(node.right) && node.right && node.right.kind !== "operand"
          ? node.right
          : makeBinary();
    } else {
      right =
        !Array.isArray(node.right) && node.right?.kind === "operand"
          ? node.right
          : makeOperand("auth_uid");
    }

    return { ...node, operator, left: node.left ?? makeOperand("column"), right };
  }

  function updateNode(root: AstNode, id: string, updater: (n: AstNode) => AstNode): AstNode {
    if (root.id === id) return updater(root);
    return {
      ...root,
      left: root.left ? updateNode(root.left, id, updater) : undefined,
      right: Array.isArray(root.right)
        ? root.right.map((child) => updateNode(child, id, updater))
        : root.right
          ? updateNode(root.right, id, updater)
          : undefined,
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

  function openAddPolicy() {
    if (ctx.isReadOnly) return;
    addingPolicy = true;
    expandedPolicy = null;
    policyForm = defaultPolicyForm();
    usingAst = null;
    withCheckAst = null;
    loadPolicyCapabilities();
  }

  function closeAddPolicy() {
    addingPolicy = false;
    expandedPolicy = null;
  }

  function openEditPolicy(p: SchemaPolicyDetail) {
    if (ctx.isReadOnly) return;
    expandedPolicy = p.name;
    addingPolicy = false;
    policyForm = {
      name: p.name,
      command: p.command,
      mode: p.permissive === false ? "RESTRICTIVE" : "PERMISSIVE",
      roles: (p.roles ?? []).join(", "),
      using: policyExpressionToText(p.using),
      with_check: policyExpressionToText(p.with_check),
    };
    initAstFromForm();
  }

  async function savePolicy(
    mode: "preview" | "apply" | "migration" = "apply",
    migrationLabel?: string | null
  ) {
    savingPolicy = true;
    try {
      const compiledUsing = showUsing && usingAst ? astToBackend(usingAst) : null;
      const compiledCheck = showWithCheck && withCheckAst ? astToBackend(withCheckAst) : null;
      const def: SchemaPolicyDefinition = {
        name: policyForm.name,
        command: policyForm.command,
        mode: policyForm.mode,
        roles: policyForm.roles
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean),
        using: compiledUsing,
        with_check: compiledCheck,
      };

      if (addingPolicy) {
        const res = await api.engine.schema.createPolicy(ctx.connId, ctx.tableName, {
          policy: def,
          schema_name: ctx.schemaName,
          ...mutation.mutationOptions(mode, migrationLabel),
        });
        if (!res.ok) {
          handleSchemaMutationFailure(api.engine.schema, res, () =>
            savePolicy("migration", migrationLabel)
          );
          return;
        }
        if (mode === "preview") {
          mutation.showSqlPreview(
            res.data,
            "Create policy",
            () => savePolicy("apply"),
            (label) => savePolicy("migration", label)
          );
          return;
        }
        mutation.completeMutation("Policy created", "Create policy", mode, res.data);
        closeAddPolicy();
        if (mode === "apply") {
          policiesLoaded = false;
          loadPolicies();
        }
      } else if (expandedPolicy) {
        const res = await api.engine.schema.alterPolicy(ctx.connId, ctx.tableName, expandedPolicy, {
          new_name: policyForm.name !== expandedPolicy ? policyForm.name : undefined,
          roles: def.roles,
          using: compiledUsing,
          with_check: compiledCheck,
          schema_name: ctx.schemaName,
          ...mutation.mutationOptions(mode, migrationLabel),
        });
        if (!res.ok) {
          handleSchemaMutationFailure(api.engine.schema, res, () =>
            savePolicy("migration", migrationLabel)
          );
          return;
        }
        if (mode === "preview") {
          mutation.showSqlPreview(
            res.data,
            "Alter policy",
            () => savePolicy("apply"),
            (label) => savePolicy("migration", label)
          );
          return;
        }
        mutation.completeMutation("Policy updated", "Alter policy", mode, res.data);
        closeAddPolicy();
        if (mode === "apply") {
          policiesLoaded = false;
          loadPolicies();
        }
      }
    } finally {
      savingPolicy = false;
    }
  }

  async function dropPolicyOperation(
    name: string,
    mode: "preview" | "apply" | "migration" = "apply",
    migrationLabel?: string | null,
    confirmTokenValue?: string | null
  ) {
    const res = await api.engine.schema.dropPolicy(ctx.connId, ctx.tableName, name, {
      schema_name: ctx.schemaName,
      confirmed: mode === "apply" && !!confirmTokenValue ? true : undefined,
      confirm_token: confirmTokenValue ?? undefined,
      ...mutation.mutationOptions(mode, migrationLabel),
    });
    if (!res.ok) {
      handleSchemaMutationFailure(api.engine.schema, res, () =>
        dropPolicyOperation(name, "migration", migrationLabel, confirmTokenValue)
      );
      return;
    }
    if (mode === "preview" || res.data.requires_confirmation) {
      mutation.showSqlPreview(
        res.data,
        `Drop policy ${name}`,
        () => dropPolicyOperation(name, "apply", null, res.data.confirm_token ?? undefined),
        (label) =>
          dropPolicyOperation(name, "migration", label, res.data.confirm_token ?? undefined)
      );
      return;
    }
    mutation.completeMutation("Policy dropped", `Drop policy ${name}`, mode, res.data);
    if (mode === "apply") {
      policiesLoaded = false;
      loadPolicies();
    }
  }

  function dropPolicy(name: string) {
    mutation.openSchemaOperationChoice({
      title: `Drop policy ${name}`,
      message: `Dropping policy "${name}" can change who can access or mutate rows. Review generated SQL before applying or save it as a migration for review.`,
      danger: true,
      preview: () => dropPolicyOperation(name, "preview"),
      apply: () => dropPolicyOperation(name, "apply"),
      saveMigration: (label) => dropPolicyOperation(name, "migration", label),
    });
  }
</script>

{#snippet astNode(
  node: AstNode,
  patch: (id: string, u: (n: AstNode) => AstNode) => void,
  columns: Array<{ name: string }>,
  depth: number
)}
  <div class="ast-node" class:ast-node--deep={depth > 0}>
    {#if node.kind === "operand"}
      <div class="ast-operand">
        <select
          class="ast-select ast-select--kind"
          value={node.operandKind}
          onchange={(e) =>
            patch(node.id, (n) => ({
              ...n,
              operandKind: (e.target as HTMLSelectElement).value as OperandKind,
            }))}
        >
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
            onchange={(e) =>
              patch(node.id, (n) => ({ ...n, column: (e.target as HTMLSelectElement).value }))}
          >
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
            oninput={(e) =>
              patch(node.id, (n) => ({ ...n, value: (e.target as HTMLInputElement).value }))}
          />
        {:else if node.operandKind === "auth_jwt_claim"}
          <input
            class="ast-input"
            type="text"
            placeholder="claim name e.g. workspace_id"
            value={node.claim ?? ""}
            oninput={(e) =>
              patch(node.id, (n) => ({ ...n, claim: (e.target as HTMLInputElement).value }))}
          />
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
          onchange={(e) =>
            patch(node.id, (n) =>
              setBinaryOperator(n, (e.target as HTMLSelectElement).value as ExprOperator)
            )}
        >
          {#each ["=", "!=", ">", ">=", "<", "<=", "AND", "OR", "IS NULL", "IS NOT NULL", "IN"] as op (op)}
            <option value={op}>{op}</option>
          {/each}
        </select>
        {#if node.operator !== "IS NULL" && node.operator !== "IS NOT NULL"}
          <div class="ast-binary__right">
            {#if node.operator === "IN"}
              <div class="ast-in-list">
                {#each Array.isArray(node.right) ? node.right : [] as rn (rn.id)}
                  {@render astNode(rn, patch, columns, depth + 1)}
                {/each}
                <button
                  type="button"
                  class="ast-add-btn"
                  onclick={() =>
                    patch(node.id, (n) => ({
                      ...n,
                      right: [...(Array.isArray(n.right) ? n.right : []), makeOperand("literal")],
                    }))}
                >
                  + value
                </button>
              </div>
            {:else if node.operator === "AND" || node.operator === "OR"}
              {@render astNode(
                !Array.isArray(node.right) && node.right ? node.right : makeBinary(),
                patch,
                columns,
                depth + 1
              )}
            {:else}
              {@render astNode(
                !Array.isArray(node.right) && node.right ? node.right : makeOperand(),
                patch,
                columns,
                depth + 1
              )}
            {/if}
          </div>
        {/if}
        {#if canNest(node)}
          <div class="ast-node-actions">
            <button
              type="button"
              class="ast-action-btn"
              onclick={() =>
                patch(node.id, (n) => ({
                  id: makeId(),
                  kind: "binary",
                  operator: "AND",
                  left: n,
                  right: makeBinary(),
                }))}
            >
              AND
            </button>
            <button
              type="button"
              class="ast-action-btn"
              onclick={() =>
                patch(node.id, (n) => ({
                  id: makeId(),
                  kind: "binary",
                  operator: "OR",
                  left: n,
                  right: makeBinary(),
                }))}
            >
              OR
            </button>
            <button
              type="button"
              class="ast-action-btn"
              onclick={() =>
                patch(node.id, (n) => ({
                  id: makeId(),
                  kind: "unary",
                  operator: "NOT",
                  expression: n,
                }))}
            >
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
          onclick={() => patch(node.id, (n) => n.expression!)}
        >
          unwrap
        </button>
      </div>
    {/if}
  </div>
{/snippet}

<div class="schema-section" id="schema-panel-policies">
  {#if ctx.loading && !details}
    <div class="schema-loading">
      <div class="schema-loading__spinner"></div>
      <p>Loading schema…</p>
    </div>
  {:else if !details}
    <div class="schema-empty">
      <p>No schema data. Click refresh to load.</p>
      <button class="btn btn--ghost" onclick={() => ctx.refresh()}>Refresh</button>
    </div>
  {:else}
    <div class="section-head">
      <div class="section-head__summary">
        <span class="section-head__title">Policies</span>
        <span class="section-head__count">{policiesData?.policies.length ?? 0}</span>
        <span class="rls-badge" class:rls-badge--on={rlsEnabled}
          >RLS {rlsEnabled ? "ON" : "OFF"}</span
        >
        {#if rlsEnabled}
          <span class="rls-badge" class:rls-badge--on={rlsForced}
            >FORCE {rlsForced ? "ON" : "OFF"}</span
          >
        {/if}
      </div>
      {#if !ctx.isReadOnly}
        <div class="section-head__actions">
          <button class="section-head__add" type="button" onclick={openAddPolicy}>
            <svg width="12" height="12" viewBox="0 0 12 12" fill="none"
              ><path
                d="M6 1v10M1 6h10"
                stroke="currentColor"
                stroke-width="1.5"
                stroke-linecap="round"
              /></svg
            >
            Add policy
          </button>
        </div>
      {/if}
    </div>
    <div class="entity-list">
      {#if !ctx.isReadOnly}
        <div class="rls-controls">
          <div class="rls-control-item">
            <span class="rls-control-label">Row Level Security</span>
            <div class="rls-operation-actions">
              <button
                class="btn btn--ghost btn--sm"
                onclick={() => toggleRls(!rlsEnabled, "preview")}
                disabled={togglingRls}>Preview SQL</button
              >
              <button
                class="btn btn--primary btn--sm"
                onclick={() => toggleRls(!rlsEnabled, "apply")}
                disabled={togglingRls}
                type="button"
                aria-label={rlsEnabled
                  ? "Apply now: disable row level security"
                  : "Apply now: enable row level security"}
                title={rlsEnabled
                  ? "Apply now: disable row level security"
                  : "Apply now: enable row level security"}
              >
                {togglingRls ? "Applying…" : "Apply now"}
              </button>
              <input
                class="editor-input editor-input--migration-label"
                type="text"
                bind:value={schemaInlineMigrationLabel}
                placeholder="Migration label"
                aria-label="Migration label"
              />
              <button
                class="btn btn--ghost btn--sm"
                onclick={() => toggleRls(!rlsEnabled, "migration", schemaInlineMigrationLabel)}
                disabled={togglingRls}>Save as migration</button
              >
            </div>
          </div>
          {#if rlsEnabled}
            <div class="rls-control-item">
              <span class="rls-control-label"
                >Force RLS (applies to table owner) — currently {rlsForced ? "on" : "off"}</span
              >
              <div class="rls-operation-actions">
                <button
                  class="btn btn--ghost btn--sm"
                  onclick={() => toggleForceRls(!rlsForced, "preview")}
                  >Preview SQL (force {rlsForced ? "off" : "on"})</button
                >
                <button
                  class="btn btn--primary btn--sm"
                  onclick={() => requestToggleForceRls(!rlsForced)}
                  type="button"
                  aria-label={rlsForced
                    ? "Apply now: disable force row level security"
                    : "Apply now: force row level security"}
                  title={rlsForced
                    ? "Apply now: disable force row level security"
                    : "Apply now: force row level security"}
                >
                  {rlsForced ? "Force off" : "Force on"}
                </button>
                <input
                  class="editor-input editor-input--migration-label"
                  type="text"
                  bind:value={schemaInlineMigrationLabel}
                  placeholder="Migration label"
                  aria-label="Migration label"
                />
                <button
                  class="btn btn--ghost btn--sm"
                  onclick={() =>
                    toggleForceRls(!rlsForced, "migration", schemaInlineMigrationLabel)}
                  >Save as migration</button
                >
              </div>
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
        {#each policyGroups() as group (group.command)}
          <div class="policy-command-group">
            <div class="policy-command-group__head">
              <strong>{group.command}</strong>
              <span>{group.policies.length} policies</span>
            </div>
            {#each group.policies as policy (policy.name)}
              {@const isExpanded = expandedPolicy === policy.name}
              {@const policyFieldPrefix = fieldId("policy", policy.name)}
              <div class="entity-row" class:entity-row--expanded={isExpanded}>
                <button
                  class="entity-row__main"
                  title="Edit policy"
                  onclick={() => (isExpanded ? closeAddPolicy() : openEditPolicy(policy))}
                >
                  <span class="entity-row__icon">
                    <svg width="11" height="11" viewBox="0 0 11 11" fill="none"
                      ><rect
                        x="0.5"
                        y="5"
                        width="10"
                        height="6"
                        rx="1"
                        stroke="var(--pulse)"
                        stroke-width="0.9"
                      /><path
                        d="M3 5V3.5a2.5 2.5 0 0 1 5 0V5"
                        stroke="var(--pulse)"
                        stroke-width="0.9"
                        stroke-linecap="round"
                      /></svg
                    >
                  </span>
                  <span class="entity-row__name mono">{policy.name}</span>
                  <span class="entity-tag">{policy.command}</span>
                  <span
                    class="entity-tag entity-tag--{policy.permissive === false
                      ? 'check'
                      : 'default'}"
                    >{policy.permissive === false ? "RESTRICTIVE" : "PERMISSIVE"}</span
                  >
                  <span class="entity-row__type">{(policy.roles ?? []).join(", ")}</span>
                  {#if policy.definition}<span class="entity-tag mono" title="Database definition"
                      >{policy.definition}</span
                    >{/if}
                  <span class="entity-row__chevron" class:rotated={isExpanded}>
                    <svg width="10" height="10" viewBox="0 0 10 10" fill="none"
                      ><path
                        d="M2.5 4l2.5 2.5 2.5-2.5"
                        stroke="currentColor"
                        stroke-width="1.2"
                        stroke-linecap="round"
                        stroke-linejoin="round"
                      /></svg
                    >
                  </span>
                </button>

                {#if isExpanded}
                  <div class="entity-editor">
                    <div class="editor-grid">
                      <div class="editor-field">
                        <label class="editor-label" for={`${policyFieldPrefix}-name`}
                          >Policy name</label
                        >
                        <input
                          id={`${policyFieldPrefix}-name`}
                          class="editor-input mono"
                          type="text"
                          bind:value={policyForm.name}
                        />
                      </div>
                      <div class="editor-field">
                        <label class="editor-label" for={`${policyFieldPrefix}-command`}
                          >Command</label
                        >
                        <select
                          id={`${policyFieldPrefix}-command`}
                          class="editor-select"
                          bind:value={policyForm.command}
                        >
                          {#each policyCommands as c (c)}<option value={c}>{c}</option>{/each}
                        </select>
                      </div>
                      <div class="editor-field">
                        <label class="editor-label" for={`${policyFieldPrefix}-mode`}>Mode</label>
                        <select
                          id={`${policyFieldPrefix}-mode`}
                          class="editor-select"
                          bind:value={policyForm.mode}
                        >
                          {#each policyModes as mode (mode)}<option value={mode}>{mode}</option
                            >{/each}
                        </select>
                      </div>
                      <div class="editor-field">
                        <label class="editor-label" for={`${policyFieldPrefix}-roles`}
                          >Roles (comma-separated)</label
                        >
                        <input
                          id={`${policyFieldPrefix}-roles`}
                          class="editor-input mono"
                          type="text"
                          bind:value={policyForm.roles}
                          placeholder="authenticated, anon"
                        />
                      </div>
                      {#if showUsing}
                        <div class="editor-field editor-field--full">
                          <div class="ast-label-row">
                            <span class="editor-label">USING expression</span>
                            {#if !usingAst}
                              <button
                                type="button"
                                class="ast-add-btn"
                                onclick={() => (usingAst = makeBinary())}>+ Add condition</button
                              >
                            {:else}
                              <button
                                type="button"
                                class="ast-add-btn ast-add-btn--clear"
                                onclick={() => (usingAst = null)}>✕ Clear</button
                              >
                            {/if}
                          </div>
                          {#if usingAst}
                            {@render astNode(
                              usingAst,
                              (id, u) => patchUsing(id, u),
                              details?.columns ?? [],
                              0
                            )}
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
                              <button
                                type="button"
                                class="ast-add-btn"
                                onclick={() => (withCheckAst = makeBinary())}
                                >+ Add condition</button
                              >
                            {:else}
                              <button
                                type="button"
                                class="ast-add-btn ast-add-btn--clear"
                                onclick={() => (withCheckAst = null)}>✕ Clear</button
                              >
                            {/if}
                          </div>
                          {#if withCheckAst}
                            {@render astNode(
                              withCheckAst,
                              (id, u) => patchCheck(id, u),
                              details?.columns ?? [],
                              0
                            )}
                          {:else}
                            <p class="editor-hint">
                              No condition — all new/updated row shapes allowed.
                            </p>
                          {/if}
                        </div>
                      {/if}
                      <div class="editor-field editor-field--full">
                        <span class="editor-label">Database expression text</span>
                        <pre class="sql-preview-block">USING: {policyExpressionToText(
                            policy.using
                          ) || "—"}
WITH CHECK: {policyExpressionToText(policy.with_check) || "—"}</pre>
                      </div>
                    </div>
                    <div class="editor-actions">
                      <button class="btn btn--ghost btn--sm" onclick={closeAddPolicy}>Cancel</button
                      >
                      <button
                        class="btn btn--ghost btn--sm"
                        onclick={() => savePolicy("preview")}
                        disabled={savingPolicy}>Preview SQL</button
                      >
                      <input
                        class="editor-input editor-input--migration-label"
                        type="text"
                        bind:value={schemaInlineMigrationLabel}
                        placeholder="Migration label"
                        aria-label="Migration label"
                      />
                      <button
                        class="btn btn--ghost btn--sm"
                        onclick={() => savePolicy("migration", schemaInlineMigrationLabel)}
                        disabled={savingPolicy}>Save as migration</button
                      >
                      <button
                        class="btn btn--primary btn--sm"
                        onclick={() => savePolicy("apply")}
                        disabled={savingPolicy}
                      >
                        {savingPolicy ? "Applying…" : "Apply now"}
                      </button>
                      <button
                        class="btn btn--danger-soft btn--sm"
                        onclick={() => dropPolicy(policy.name)}>Drop policy</button
                      >
                    </div>
                  </div>
                {/if}
              </div>
            {/each}
          </div>
        {/each}

        {#if addingPolicy}
          {@const newPolicyFieldPrefix = fieldId("new-policy")}
          <div class="entity-add-form">
            <div class="entity-add-form__head">
              <span class="entity-add-form__title">New policy</span>
              <button
                class="icon-btn"
                type="button"
                onclick={closeAddPolicy}
                aria-label="Close new policy form"
                title="Close new policy form"
              >
                <svg width="13" height="13" viewBox="0 0 13 13" fill="none"
                  ><path
                    d="M2 2l9 9M11 2L2 11"
                    stroke="currentColor"
                    stroke-width="1.3"
                    stroke-linecap="round"
                  /></svg
                >
              </button>
            </div>
            <div class="editor-grid">
              <div class="editor-field">
                <label class="editor-label" for={`${newPolicyFieldPrefix}-name`}>Policy name</label>
                <input
                  id={`${newPolicyFieldPrefix}-name`}
                  class="editor-input mono"
                  type="text"
                  bind:value={policyForm.name}
                  placeholder="policy_name"
                />
              </div>
              <div class="editor-field">
                <label class="editor-label" for={`${newPolicyFieldPrefix}-command`}>Command</label>
                <select
                  id={`${newPolicyFieldPrefix}-command`}
                  class="editor-select"
                  bind:value={policyForm.command}
                >
                  {#each policyCommands as c (c)}<option value={c}>{c}</option>{/each}
                </select>
              </div>
              <div class="editor-field">
                <label class="editor-label" for={`${newPolicyFieldPrefix}-mode`}>Mode</label>
                <select
                  id={`${newPolicyFieldPrefix}-mode`}
                  class="editor-select"
                  bind:value={policyForm.mode}
                >
                  {#each policyModes as mode (mode)}<option value={mode}>{mode}</option>{/each}
                </select>
              </div>
              <div class="editor-field">
                <label class="editor-label" for={`${newPolicyFieldPrefix}-roles`}
                  >Roles (comma-separated)</label
                >
                <input
                  id={`${newPolicyFieldPrefix}-roles`}
                  class="editor-input mono"
                  type="text"
                  bind:value={policyForm.roles}
                  placeholder="authenticated"
                />
              </div>
              {#if showUsing}
                <div class="editor-field editor-field--full">
                  <div class="ast-label-row">
                    <span class="editor-label">USING expression</span>
                    {#if !usingAst}
                      <button
                        type="button"
                        class="ast-add-btn"
                        onclick={() => (usingAst = makeBinary())}>+ Add condition</button
                      >
                    {:else}
                      <button
                        type="button"
                        class="ast-add-btn ast-add-btn--clear"
                        onclick={() => (usingAst = null)}>✕ Clear</button
                      >
                    {/if}
                  </div>
                  {#if usingAst}
                    {@render astNode(
                      usingAst,
                      (id, u) => patchUsing(id, u),
                      details?.columns ?? [],
                      0
                    )}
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
                      <button
                        type="button"
                        class="ast-add-btn"
                        onclick={() => (withCheckAst = makeBinary())}>+ Add condition</button
                      >
                    {:else}
                      <button
                        type="button"
                        class="ast-add-btn ast-add-btn--clear"
                        onclick={() => (withCheckAst = null)}>✕ Clear</button
                      >
                    {/if}
                  </div>
                  {#if withCheckAst}
                    {@render astNode(
                      withCheckAst,
                      (id, u) => patchCheck(id, u),
                      details?.columns ?? [],
                      0
                    )}
                  {:else}
                    <p class="editor-hint">No condition — all new/updated row shapes allowed.</p>
                  {/if}
                </div>
              {/if}
            </div>
            <div class="editor-actions">
              <button class="btn btn--ghost btn--sm" onclick={closeAddPolicy}>Cancel</button>
              <button
                class="btn btn--ghost btn--sm"
                onclick={() => savePolicy("preview")}
                disabled={savingPolicy}>Preview SQL</button
              >
              <input
                class="editor-input editor-input--migration-label"
                type="text"
                bind:value={schemaInlineMigrationLabel}
                placeholder="Migration label"
                aria-label="Migration label"
              />
              <button
                class="btn btn--ghost btn--sm"
                onclick={() => savePolicy("migration", schemaInlineMigrationLabel)}
                disabled={savingPolicy}>Save as migration</button
              >
              <button
                class="btn btn--primary btn--sm"
                onclick={() => savePolicy("apply")}
                disabled={savingPolicy}
              >
                {savingPolicy ? "Applying…" : "Apply now"}
              </button>
            </div>
          </div>
        {/if}

        {#if !policiesData?.policies.length && !addingPolicy && policiesLoaded}
          <div class="empty-section">
            No policies defined{rlsEnabled ? "" : " — enable RLS to use policies"}
          </div>
        {/if}
      {/if}
    </div>
  {/if}
</div>

<SchemaSaveMigrationHost
  {mutation}
  api={api.engine.migrations}
  workspaceSlug={ctx.slug}
  connectionId={ctx.connId}
  token={readAccessToken()}
  onCreated={ctx.refresh}
/>
{#if mutation.schemaOperationChoice}
  {@const choice = mutation.schemaOperationChoice}
  <Modal title={choice.title} onclose={mutation.closeSchemaOperationChoice} danger={choice.danger}>
    {#snippet body()}
      <div class:schema-operation-warning={choice.danger} class="schema-operation-copy">
        {choice.message}
      </div>
      <div class="editor-field">
        <label class="editor-label" for="schema-operation-migration-label">Migration label</label>
        <input
          id="schema-operation-migration-label"
          class="editor-input"
          type="text"
          bind:value={choice.migrationLabel}
          placeholder="Optional migration label"
        />
      </div>
    {/snippet}
    {#snippet footer()}
      <button class="btn btn--ghost" onclick={mutation.closeSchemaOperationChoice}>Cancel</button>
      <button
        class="btn btn--ghost"
        onclick={() => mutation.runSchemaOperationChoice("preview")}
        disabled={mutation.schemaOperationChoiceBusy !== null}
      >
        {mutation.schemaOperationChoiceBusy === "preview" ? "Previewing…" : "Preview SQL"}
      </button>
      <button
        class="btn btn--ghost"
        onclick={() => mutation.runSchemaOperationChoice("migration")}
        disabled={mutation.schemaOperationChoiceBusy !== null}
      >
        {mutation.schemaOperationChoiceBusy === "migration" ? "Saving…" : "Save as migration"}
      </button>
      <button
        class={choice.danger ? "btn btn--danger" : "btn btn--primary"}
        onclick={() => mutation.runSchemaOperationChoice("apply")}
        disabled={mutation.schemaOperationChoiceBusy !== null}
      >
        {mutation.schemaOperationChoiceBusy === "apply" ? "Applying…" : "Apply now"}
      </button>
    {/snippet}
  </Modal>
{/if}

{#if mutation.sqlPreview}
  {@const preview = mutation.sqlPreview}
  <Modal
    title={`Operation result — ${mutation.sqlPreviewLabel}`}
    onclose={mutation.closeSqlPreview}
  >
    {#snippet body()}
      {#if preview.error}
        <div class="sql-preview-error">{preview.error}</div>
      {:else}
        {#each preview.sql as stmt (stmt)}
          <pre class="sql-preview-block">{stmt}</pre>
        {/each}
      {/if}
      {#if mutation.responseWarnings(preview).length}
        <div class="sql-preview-warn">
          <strong>Backend warnings / health checks:</strong>
          <ul class="operation-list">
            {#each mutation.responseWarnings(preview) as warning (warning)}
              <li>{warning}</li>
            {/each}
          </ul>
        </div>
      {/if}
      {#if preview.extensions_required?.length}
        <div class="sql-preview-warn">
          <strong>Extensions required:</strong>
          {preview.extensions_required.join(", ")}
        </div>
      {/if}
      {#if preview.requires_confirmation}
        <div class="sql-preview-warn">
          This operation requires confirmation before applying. The backend confirmation token will
          be sent with Apply now.
        </div>
      {/if}
      {#if preview.migration_id || preview.migration_version || preview.migration_label}
        <div class="sql-preview-info">
          <strong>Migration metadata:</strong>
          <ul class="operation-list">
            {#if preview.migration_id}<li>
                ID: <span class="mono">{preview.migration_id}</span>
              </li>{/if}
            {#if preview.migration_version}<li>
                Version: <span class="mono">{preview.migration_version}</span>
              </li>{/if}
            {#if preview.migration_label}<li>Label: {preview.migration_label}</li>{/if}
          </ul>
        </div>
      {/if}
      {#if mutation.canSaveMigration && !preview.error}
        <div class="editor-field">
          <label class="editor-label" for="sql-preview-migration-label">Migration label</label>
          <input
            id="sql-preview-migration-label"
            class="editor-input"
            type="text"
            bind:value={mutation.sqlPreviewMigrationLabel}
            placeholder="Optional migration label"
          />
        </div>
      {/if}
    {/snippet}
    {#snippet footer()}
      <button class="btn btn--ghost" onclick={mutation.closeSqlPreview}>Cancel</button>
      {#if mutation.canSaveMigration && !preview.error}
        <button
          class="btn btn--ghost"
          onclick={mutation.saveSqlPreviewAsMigration}
          disabled={mutation.savingSqlMigration || mutation.applyingSqlPreview}
        >
          {mutation.savingSqlMigration ? "Saving…" : "Save as migration"}
        </button>
      {/if}
      {#if mutation.canApplyPreview && !preview.error}
        <button
          class="btn btn--primary"
          onclick={mutation.applySqlPreview}
          disabled={mutation.applyingSqlPreview || mutation.savingSqlMigration}
        >
          {mutation.applyingSqlPreview ? "Applying…" : "Apply now"}
        </button>
      {/if}
    {/snippet}
  </Modal>
{/if}

<style>
  .mono {
    font-family: var(--font-mono);
  }

  .schema-loading,
  .schema-empty {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 0.75rem;
    padding: 4rem 2rem;
    color: var(--text-muted);
    font-size: 0.875rem;
  }
  .schema-loading__spinner {
    width: 24px;
    height: 24px;
    border-radius: 50%;
    border: 2px solid var(--border);
    border-top-color: var(--brand);
    animation: spin 0.7s linear infinite;
  }
  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }

  .schema-section {
    border-bottom: 1px solid var(--border);
  }

  .schema-section > .section-head {
    display: flex;
    align-items: center;
    gap: 0.625rem;
    width: 100%;
    padding: 0.875rem 1.25rem;
    transition: background 0.1s;
  }

  .section-head__summary {
    display: flex;
    align-items: center;
    gap: 0.625rem;
    flex: 1;
    min-width: 0;
    padding: 0;
    text-align: left;
    font-family: var(--font-sans);
    color: var(--text-primary);
  }

  .section-head__title {
    font-size: 0.875rem;
    font-weight: 600;
    color: var(--text-primary);
  }

  .section-head__count {
    font-size: 0.6875rem;
    font-weight: 700;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    border-radius: 999px;
    padding: 1px 7px;
    color: var(--text-muted);
  }

  .section-head__actions {
    display: flex;
    align-items: center;
    gap: 0.25rem;
    flex-shrink: 0;
  }

  .section-head__add {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 2px 8px;
    font-size: 0.75rem;
    font-weight: 500;
    color: var(--brand);
    background: var(--brand-subtle);
    border: 1px solid var(--brand-border);
    border-radius: 999px;
    cursor: pointer;
    font-family: var(--font-sans);
    transition: all 0.12s;
  }
  .section-head__add:hover {
    background: color-mix(in oklab, var(--brand) 15%, transparent);
  }

  .entity-list {
    display: flex;
    flex-direction: column;
  }

  .entity-row {
    border-top: 1px solid var(--border);
  }

  .entity-row--expanded {
    background: color-mix(in oklab, var(--brand) 3%, var(--surface));
  }

  .entity-row__main {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    padding: 0.625rem 1.25rem;
    width: 100%;
    background: none;
    border: none;
    text-align: left;
    font-family: var(--font-sans);
    cursor: pointer;
  }

  .entity-row__icon {
    display: flex;
    align-items: center;
    flex-shrink: 0;
  }

  .entity-row__name {
    font-family: var(--font-mono);
    font-size: 0.8125rem;
    font-weight: 600;
    color: var(--text-primary);
    white-space: nowrap;
  }

  .entity-row__type {
    font-size: 0.75rem;
    color: var(--text-muted);
    font-family: var(--font-mono);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    flex: 1;
    display: flex;
    align-items: center;
    gap: 4px;
  }

  .entity-row__chevron {
    display: flex;
    align-items: center;
    color: var(--text-muted);
    transition: transform 0.2s;
    flex-shrink: 0;
    margin-left: auto;
  }
  .entity-row__chevron.rotated {
    transform: rotate(180deg);
  }

  .entity-tag {
    display: inline-flex;
    align-items: center;
    padding: 1px 5px;
    border-radius: 3px;
    font-size: 0.5625rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    color: var(--text-muted);
    white-space: nowrap;
    flex-shrink: 0;
  }
  .entity-tag--default {
    background: color-mix(in oklab, var(--success) 8%, transparent);
    color: var(--success);
    border-color: var(--success-border);
  }
  .entity-tag--check {
    background: color-mix(in oklab, var(--info) 10%, transparent);
    color: var(--info);
    border-color: var(--info-border);
  }

  .entity-editor,
  .entity-add-form {
    padding: 1rem 1.25rem 1.25rem;
    background: var(--surface-subtle);
    border-top: 1px solid var(--border);
  }

  .entity-add-form__head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 0.875rem;
  }

  .entity-add-form__title {
    font-size: 0.8125rem;
    font-weight: 600;
    color: var(--text-primary);
  }

  .editor-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(200px, 1fr));
    gap: 0.75rem;
    margin-bottom: 1rem;
  }

  .editor-field {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  .editor-field--full {
    grid-column: 1 / -1;
  }

  .editor-label {
    font-size: 0.6875rem;
    font-weight: 600;
    color: var(--text-muted);
    text-transform: uppercase;
    letter-spacing: 0.04em;
  }

  .editor-input {
    padding: 0.4375rem 0.625rem;
    font-family: var(--font-sans);
    font-size: 0.8125rem;
    color: var(--text-primary);
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    outline: none;
    transition: border-color 0.15s;
    width: 100%;
  }
  .editor-input.mono {
    font-family: var(--font-mono);
  }
  .editor-input:focus {
    border-color: var(--brand);
  }

  .editor-select {
    padding: 0.4375rem 0.625rem;
    font-family: var(--font-sans);
    font-size: 0.8125rem;
    color: var(--text-primary);
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    outline: none;
    cursor: pointer;
    width: 100%;
  }
  .editor-select:focus {
    border-color: var(--brand);
  }

  .editor-hint {
    font-size: 0.6875rem;
    color: var(--text-muted);
    margin: 2px 0 0;
    line-height: 1.4;
  }

  .editor-actions {
    display: flex;
    gap: 0.5rem;
    flex-wrap: wrap;
  }

  .empty-section {
    padding: 1.25rem;
    text-align: center;
    font-size: 0.8125rem;
    color: var(--text-muted);
    font-style: italic;
  }

  .rls-controls {
    padding: 0.75rem 1.25rem;
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    background: var(--surface-subtle);
    border-top: 1px solid var(--border);
  }

  .rls-control-item {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
  }

  .rls-control-label {
    font-size: 0.8125rem;
    color: var(--text-secondary);
  }

  .rls-operation-actions {
    display: inline-flex;
    align-items: center;
    gap: 0.375rem;
    flex-wrap: wrap;
  }

  .rls-badge {
    display: inline-flex;
    align-items: center;
    padding: 1px 6px;
    border-radius: 999px;
    font-size: 0.5625rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    color: var(--text-muted);
    flex-shrink: 0;
  }
  .rls-badge--on {
    background: var(--success-subtle);
    border-color: var(--success-border);
    color: var(--success);
  }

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

  .policy-command-group {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
  }

  .policy-command-group__head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 0.5rem 0.75rem;
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    background: var(--surface-subtle);
    color: var(--text-secondary);
    font-size: 0.8125rem;
  }

  .ast-label-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
    margin-bottom: 0.5rem;
  }
  .ast-add-btn {
    font-size: 0.6875rem;
    font-weight: 600;
    color: var(--brand);
    background: var(--brand-subtle);
    border: 1px solid var(--brand-border);
    border-radius: 999px;
    padding: 2px 8px;
    cursor: pointer;
    font-family: var(--font-sans);
    transition: all 0.12s;
  }
  .ast-add-btn:hover {
    background: color-mix(in oklab, var(--brand) 15%, transparent);
  }
  .ast-add-btn--clear {
    color: var(--error);
    background: var(--error-subtle);
    border-color: var(--error-border);
  }
  .ast-node {
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    padding: 0.625rem;
    background: var(--surface);
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
  }
  .ast-node--deep {
    border-color: var(--brand-border);
    background: color-mix(in oklab, var(--brand) 3%, var(--surface));
  }
  .ast-operand {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    flex-wrap: wrap;
  }
  .ast-binary {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
  }
  .ast-binary__left,
  .ast-binary__right {
    flex: 1;
  }
  .ast-unary {
    display: flex;
    align-items: flex-start;
    gap: 0.5rem;
  }
  .ast-not-label {
    font-size: 0.6875rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: var(--pulse);
    background: var(--pulse-subtle);
    border: 1px solid var(--pulse-border);
    border-radius: 3px;
    padding: 2px 6px;
    flex-shrink: 0;
    margin-top: 10px;
  }
  .ast-in-list {
    display: flex;
    flex-direction: column;
    gap: 0.375rem;
  }
  .ast-select {
    padding: 0.3125rem 0.5rem;
    font-family: var(--font-sans);
    font-size: 0.75rem;
    color: var(--text-primary);
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    outline: none;
    cursor: pointer;
  }
  .ast-select:focus {
    border-color: var(--brand);
  }
  .ast-select--op {
    font-weight: 700;
    color: var(--brand);
    min-width: 80px;
  }
  .ast-select--kind {
    min-width: 130px;
  }
  .ast-select--col {
    flex: 1;
    font-family: var(--font-mono);
  }
  .ast-input {
    padding: 0.3125rem 0.5rem;
    font-family: var(--font-mono);
    font-size: 0.75rem;
    color: var(--text-primary);
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    outline: none;
    flex: 1;
    min-width: 100px;
  }
  .ast-input:focus {
    border-color: var(--brand);
  }
  .ast-node-actions {
    display: flex;
    gap: 0.25rem;
    flex-wrap: wrap;
  }
  .ast-action-btn {
    font-size: 0.625rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    padding: 2px 7px;
    border-radius: 999px;
    border: 1px solid var(--border);
    background: var(--surface-subtle);
    color: var(--text-muted);
    cursor: pointer;
    font-family: var(--font-sans);
    transition: all 0.12s;
  }
  .ast-action-btn:hover {
    border-color: var(--brand);
    color: var(--brand);
    background: var(--brand-subtle);
  }
  .ast-action-btn--remove {
    color: var(--error);
    border-color: var(--error-border);
    background: var(--error-subtle);
  }
  .ast-action-btn--remove:hover {
    background: color-mix(in oklab, var(--error) 15%, transparent);
  }

  .btn {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 0.3125rem 0.625rem;
    font-family: var(--font-sans);
    font-size: 0.8125rem;
    font-weight: 500;
    border-radius: var(--radius-md);
    cursor: pointer;
    border: 1px solid transparent;
    white-space: nowrap;
    transition: all 0.12s;
  }
  .btn--primary {
    background: var(--brand);
    color: #fff;
    border-color: var(--brand);
  }
  .btn--primary:hover:not(:disabled) {
    background: var(--brand-hover);
  }
  .btn--ghost {
    background: var(--surface);
    color: var(--text-secondary);
    border-color: var(--border);
  }
  .btn--ghost:hover {
    border-color: var(--border-strong);
    color: var(--text-primary);
  }
  .btn--secondary {
    background: var(--surface-subtle);
    color: var(--text-primary);
    border-color: var(--border-strong);
  }
  .btn--danger,
  .btn--danger-soft {
    background: var(--error-subtle);
    color: var(--error);
    border-color: var(--error-border);
  }
  .btn--danger {
    background: var(--error);
    color: #fff;
  }
  .btn--sm {
    padding: 0.1875rem 0.5rem;
    font-size: 0.75rem;
  }
  .btn:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }

  .icon-btn {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 26px;
    height: 26px;
    background: none;
    border: none;
    cursor: pointer;
    color: var(--text-muted);
    border-radius: var(--radius-sm);
    transition: all 0.12s;
  }
  .icon-btn:hover {
    background: var(--surface-subtle);
    color: var(--text-primary);
  }

  .sql-preview-block {
    font-family: var(--font-mono);
    font-size: 0.8125rem;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    padding: 0.625rem 0.75rem;
    white-space: pre-wrap;
    word-break: break-word;
    margin: 0;
  }

  .sql-preview-error {
    color: var(--error);
    font-size: 0.8125rem;
  }

  .sql-preview-warn,
  .sql-preview-info {
    font-size: 0.8125rem;
    color: var(--text-secondary);
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    padding: 0.625rem 0.75rem;
  }

  .operation-list {
    margin: 0.375rem 0 0;
    padding-left: 1rem;
  }

  .schema-operation-copy {
    font-size: 0.8125rem;
    color: var(--text-secondary);
    line-height: 1.5;
  }

  .schema-operation-warning {
    color: var(--warning);
  }
</style>
