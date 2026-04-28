// src/lib/utils/sql.ts
/**
 * SQL utilities
 *
 * Lightweight helpers for working with SQL strings in the UI.
 * No heavy parser — for real formatting use the backend or CodeMirror.
 */

// ── Identifier quoting ────────────────────────────────────────────────────────

const PG_RESERVED = new Set([
	'all','analyse','analyze','and','any','array','as','asc','asymmetric','both',
	'case','cast','check','collate','column','constraint','create','current_catalog',
	'current_date','current_role','current_schema','current_time','current_timestamp',
	'current_user','default','deferrable','desc','distinct','do','else','end',
	'except','false','fetch','for','foreign','from','grant','group','having',
	'in','initially','intersect','into','lateral','leading','limit','localtime',
	'localtimestamp','not','null','offset','on','only','or','order','placing',
	'primary','references','returning','select','session_user','some','symmetric',
	'table','then','to','trailing','true','union','unique','user','using',
	'variadic','verbose','when','where','window','with',
]);

/**
 * Quote a PostgreSQL identifier if needed.
 * Preserves already-quoted identifiers.
 * @example quoteIdentifier('my table') → '"my table"'
 * @example quoteIdentifier('users') → 'users'
 * @example quoteIdentifier('order') → '"order"'
 */
export function quoteIdentifier(name: string): string {
	if (name.startsWith('"') && name.endsWith('"')) return name;

	const needsQuoting =
		!/^[a-z_][a-z0-9_$]*$/.test(name) ||
		PG_RESERVED.has(name.toLowerCase());

	return needsQuoting ? `"${name.replace(/"/g, '""')}"` : name;
}

/**
 * Quote a schema-qualified identifier pair.
 * @example qualifyIdentifier('public', 'users') → 'public.users'
 */
export function qualifyIdentifier(schema: string, table: string): string {
	return `${quoteIdentifier(schema)}.${quoteIdentifier(table)}`;
}

// ── Value quoting ─────────────────────────────────────────────────────────────

/**
 * Escape a string literal for embedding in a SQL snippet (display only — not for execution).
 * For real parameterized queries, always use the API.
 */
export function quoteLiteral(value: string): string {
	return `'${value.replace(/'/g, "''")}'`;
}

// ── Basic formatting ──────────────────────────────────────────────────────────

/**
 * Normalize whitespace in a SQL string.
 * Collapses multiple spaces/newlines, trims, adds semicolon if missing.
 */
export function normalizeSql(sql: string): string {
	const trimmed = sql.trim().replace(/\s+/g, ' ');
	return trimmed.endsWith(';') ? trimmed : `${trimmed};`;
}

/**
 * Extract individual statements from a multi-statement SQL string.
 * Splits on semicolons that are not inside quotes or parens.
 */
export function splitStatements(sql: string): string[] {
	const statements: string[] = [];
	let current = '';
	let depth   = 0;
	let inSingle = false;
	let inDouble = false;

	for (let i = 0; i < sql.length; i++) {
		const ch   = sql[i];
		const prev = sql[i - 1];

		if (ch === "'" && !inDouble && prev !== '\\') inSingle = !inSingle;
		if (ch === '"' && !inSingle && prev !== '\\') inDouble = !inDouble;
		if (!inSingle && !inDouble) {
			if (ch === '(') depth++;
			if (ch === ')') depth--;
		}

		if (ch === ';' && !inSingle && !inDouble && depth === 0) {
			const stmt = current.trim();
			if (stmt) statements.push(stmt + ';');
			current = '';
		} else {
			current += ch;
		}
	}

	const last = current.trim();
	if (last) statements.push(last);

	return statements;
}

/**
 * Detect the primary statement type.
 */
export type SqlStatementType =
	| 'SELECT' | 'INSERT' | 'UPDATE' | 'DELETE' | 'CREATE' | 'ALTER'
	| 'DROP' | 'TRUNCATE' | 'EXPLAIN' | 'WITH' | 'UNKNOWN';

export function detectStatementType(sql: string): SqlStatementType {
	const first = sql.trim().toUpperCase().split(/\s+/)[0];
	const known = ['SELECT','INSERT','UPDATE','DELETE','CREATE','ALTER','DROP','TRUNCATE','EXPLAIN','WITH'];
	return (known.includes(first) ? first : 'UNKNOWN') as SqlStatementType;
}

/**
 * True if the SQL is a read-only statement (SELECT, EXPLAIN, WITH … SELECT).
 * Not a security check — just for UI hints.
 */
export function isReadOnly(sql: string): boolean {
	const type = detectStatementType(sql);
	return type === 'SELECT' || type === 'EXPLAIN' || type === 'WITH';
}

/**
 * True if the SQL is destructive (DROP, TRUNCATE, DELETE without WHERE, etc.)
 * Rough heuristic for UI warnings.
 */
export function isDestructive(sql: string): boolean {
	const upper = sql.trim().toUpperCase();
	if (upper.startsWith('DROP'))     return true;
	if (upper.startsWith('TRUNCATE')) return true;
	// DELETE without a WHERE clause
	if (upper.startsWith('DELETE') && !upper.includes('WHERE')) return true;
	return false;
}

// ── Display helpers ───────────────────────────────────────────────────────────

/**
 * Add line numbers to a SQL string for display.
 * Returns an array of { line, content } objects.
 */
export function addLineNumbers(sql: string): Array<{ line: number; content: string }> {
	return sql.split('\n').map((content, i) => ({ line: i + 1, content }));
}

/**
 * Strip SQL comments (-- line comments and /* block comments *\/).
 */
export function stripComments(sql: string): string {
	// Block comments
	let result = sql.replace(/\/\*[\s\S]*?\*\//g, '');
	// Line comments
	result = result.replace(/--[^\n]*/g, '');
	return result.trim();
}

/**
 * Extract table names referenced in a SQL query (naive, regex-based).
 * Good enough for autocomplete hints — not a real parser.
 */
export function extractTableNames(sql: string): string[] {
	const clean  = stripComments(sql).toUpperCase();
	const found  = new Set<string>();
	const regex  = /(?:FROM|JOIN|UPDATE|INTO|TABLE)\s+([a-z0-9_"]+(?:\.[a-z0-9_"]+)?)/gi;
	let match;

	while ((match = regex.exec(clean)) !== null) {
		const name = match[1].toLowerCase().replace(/"/g, '');
		if (name) found.add(name);
	}

	return Array.from(found);
}

/**
 * Build a simple SELECT * query for a table.
 */
export function buildSelectAll(table: string, schema = 'public', limit = 100): string {
	return `SELECT *\nFROM ${qualifyIdentifier(schema, table)}\nLIMIT ${limit};`;
}

/**
 * Build a count query for a table.
 */
export function buildCount(table: string, schema = 'public'): string {
	return `SELECT COUNT(*) FROM ${qualifyIdentifier(schema, table)};`;
}
