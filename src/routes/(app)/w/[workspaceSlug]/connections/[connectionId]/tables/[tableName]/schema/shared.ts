import type {
  SchemaCheckConstraintDefinition,
  SchemaForeignKeyDefinition,
  SchemaIndexDefinition,
  SchemaPolicyDetail,
  SchemaPolicyExpression,
  SchemaUniqueConstraintDefinition,
} from "#lib/api/index.ts";

/**
 * Renders a policy expression tree (from the database) as a plain-text SQL-ish string.
 * Used for dependency/column-usage text-matching, and to seed a raw-text form field before
 * an AST builder tries to re-derive a structured tree from it.
 */
export function policyExpressionToText(expr: SchemaPolicyExpression | null | undefined): string {
  if (!expr) return "";
  if (expr.kind === "column") return String(expr.value ?? "");
  if (expr.kind === "literal") return JSON.stringify(expr.value ?? null);
  if (expr.kind === "auth_uid") return "auth.uid()";
  if (expr.kind === "current_user") return "current_user";
  if (expr.kind === "current_role") return "current_role";
  if (expr.kind === "auth_jwt_claim") return `auth.jwt_claim(${JSON.stringify(expr.value ?? "")})`;
  if (expr.operator === "NOT" && expr.operands?.length)
    return `NOT (${policyExpressionToText(expr.operands[0])})`;
  if (expr.operator === "IN" && expr.left)
    return `${policyExpressionToText(expr.left)} IN (${(expr.operands ?? [])
      .map((o) => policyExpressionToText(o))
      .join(", ")})`;
  if (expr.operator && expr.left)
    return `${policyExpressionToText(expr.left)} ${expr.operator}${
      expr.right ? ` ${policyExpressionToText(expr.right)}` : ""
    }`;
  return "";
}

export function indexCoversColumn(indexes: SchemaIndexDefinition[], columnName: string): boolean {
  return indexes.some((index) => index.columns.includes(columnName));
}

export function missingIndexWarnings(
  indexes: SchemaIndexDefinition[],
  foreignKeys: SchemaForeignKeyDefinition[],
  policies: SchemaPolicyDetail[],
  columns: Array<{ name: string }>
): string[] {
  const warnings: string[] = [];
  for (const fk of foreignKeys) {
    for (const column of fk.columns) {
      if (!indexCoversColumn(indexes, column)) {
        warnings.push(`Foreign key column ${column} has no visible supporting index.`);
      }
    }
  }

  for (const policy of policies) {
    const text = `${policyExpressionToText(policy.using)} ${policyExpressionToText(policy.with_check)}`;
    for (const column of columns) {
      if (text.includes(column.name) && !indexCoversColumn(indexes, column.name)) {
        warnings.push(
          `Policy ${policy.name} references ${column.name}, but no visible index covers it.`
        );
      }
    }
  }

  return [...new Set(warnings)];
}

export function columnDependencies(
  columnName: string,
  indexes: SchemaIndexDefinition[],
  foreignKeys: SchemaForeignKeyDefinition[],
  uniqueConstraints: SchemaUniqueConstraintDefinition[],
  checkConstraints: SchemaCheckConstraintDefinition[],
  policies: SchemaPolicyDetail[]
): string[] {
  const dependencies: string[] = [];
  for (const index of indexes) {
    if (index.columns.includes(columnName)) dependencies.push(`Index ${index.name}`);
  }
  for (const fk of foreignKeys) {
    if (fk.columns.includes(columnName)) dependencies.push(`Foreign key ${fk.name}`);
  }
  for (const unique of uniqueConstraints) {
    if (unique.columns.includes(columnName)) dependencies.push(`Unique constraint ${unique.name}`);
  }
  for (const check of checkConstraints) {
    if ((check.expression ?? "").includes(columnName))
      dependencies.push(`Check constraint ${check.name}`);
  }
  for (const policy of policies) {
    if (
      `${policyExpressionToText(policy.using)} ${policyExpressionToText(policy.with_check)}`.includes(
        columnName
      )
    ) {
      dependencies.push(`Policy ${policy.name}`);
    }
  }
  return dependencies;
}

export function canonicalTableHref(
  workspaceSlug: string,
  connId: string,
  table: string,
  schemaName?: string | null
): string {
  const base = `/w/${workspaceSlug}/connections/${connId}/tables/${table}`;
  return schemaName ? `${base}?schema=${encodeURIComponent(schemaName)}` : base;
}

function toDomIdPart(value: string | number): string {
  return (
    String(value)
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, "-")
      .replace(/^-+|-+$/g, "") || "field"
  );
}

/** Builds a stable DOM id from arbitrary parts (used to namespace form field ids per row). */
export function fieldId(...parts: Array<string | number>): string {
  return parts.map(toDomIdPart).join("-");
}

/** Normalizes a possibly-null/undefined confirm token into `undefined` for a request body. */
export function confirmToken(token: string | null | undefined): string | undefined {
  return token ?? undefined;
}
