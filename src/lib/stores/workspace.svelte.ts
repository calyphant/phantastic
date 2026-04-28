// src/lib/stores/workspace.svelte.ts
/**
 * Workspace Store
 *
 * Manages the active workspace and active connection context.
 * Also holds the schema tree state (collapsed nodes, selected table)
 * so it persists across navigating between pages within a connection.
 *
 * Usage:
 *   import { workspace } from '$lib/stores/workspace.svelte';
 *   workspace.active           // Workspace | null
 *   workspace.allWorkspaces    // Workspace[]
 *   workspace.connection       // Connection | null
 *   workspace.schemaTree       // SchemaTreeState
 *   workspace.setActive(ws)
 *   workspace.setConnection(conn)
 */

import type { Workspace } from '$lib/api/teams';
import type { Connection } from '$lib/api/connections';
import type { SchemaSnapshot, TableInfo, EnumInfo } from '$lib/api/schema';
import { auth } from '$lib/stores/auth.svelte';
import { SvelteSet } from 'svelte/reactivity';

// ── Schema tree state ─────────────────────────────────────────────────────────

export interface SchemaTreeState {
	snapshot:         SchemaSnapshot | null;
	isLoading:        boolean;
	error:            string | null;
	expandedTables:   Set<string>;
	selectedTable:    string | null;
	lastRefreshedAt:  number | null;
}

// ── Active connection context ─────────────────────────────────────────────────

export interface ConnectionContext {
	connection:  Connection;
	schema:      SchemaTreeState;
}

const ACTIVE_WORKSPACE_KEY = 'calyph:workspace_id';

function createWorkspaceStore() {
	let allWorkspaces = $state<Workspace[]>([]);
	let active        = $state<Workspace | null>(null);
	let connection    = $state<Connection | null>(null);

	let schema = $state<SchemaTreeState>({
		snapshot:        null,
		isLoading:       false,
		error:           null,
		expandedTables:  new SvelteSet(),
		selectedTable:   null,
		lastRefreshedAt: null,
	});

	// ── Workspace management ───────────────────────────────────────────────

	function setWorkspaces(workspaces: Workspace[]) {
		allWorkspaces = workspaces;

		// Restore last-used workspace
		const storedId = typeof localStorage !== 'undefined'
			? localStorage.getItem(ACTIVE_WORKSPACE_KEY)
			: null;

		const match = workspaces.find(w => w.id === storedId) ?? workspaces[0] ?? null;
		if (match) setActive(match);
	}

	function setActive(ws: Workspace) {
		const oldId = active?.id;
		active = ws;
		if (typeof localStorage !== 'undefined') {
			localStorage.setItem(ACTIVE_WORKSPACE_KEY, ws.id);
		}

		// Synchronize the auth token with the new workspace ID
		if (ws.id !== oldId) {
			void auth.switchWorkspace(ws.id);
		}
	}

	// ── Connection context ─────────────────────────────────────────────────

	function setConnection(conn: Connection | null) {
		if (conn?.id !== connection?.id) {
			// Reset schema state when switching connections
			schema = {
				snapshot:        null,
				isLoading:       false,
				error:           null,
				expandedTables:  new SvelteSet(),
				selectedTable:   null,
				lastRefreshedAt: null,
			};
		}
		connection = conn;
	}

	// ── Schema tree state ──────────────────────────────────────────────────

	function setSchemaLoading(loading: boolean) {
		schema.isLoading = loading;
		if (loading) schema.error = null;
	}

	function setSchemaSnapshot(snapshot: SchemaSnapshot) {
		schema.snapshot        = snapshot;
		schema.isLoading       = false;
		schema.error           = null;
		schema.lastRefreshedAt = Date.now();
	}

	function setSchemaError(error: string) {
		schema.error     = error;
		schema.isLoading = false;
	}

	function toggleTableExpanded(tableName: string) {
		if (schema.expandedTables.has(tableName)) {
			schema.expandedTables.delete(tableName);
		} else {
			schema.expandedTables.add(tableName);
		}
	}

	function setSelectedTable(tableName: string | null) {
		schema.selectedTable = tableName;
	}

	function expandTable(tableName: string) {
		schema.expandedTables.add(tableName);
	}

	function collapseAll() {
		schema.expandedTables.clear();
	}

	// ── Derived helpers ────────────────────────────────────────────────────

	const tables = $derived<TableInfo[]>(schema.snapshot?.tables ?? []);
	const enums  = $derived<EnumInfo[]>(schema.snapshot?.enums ?? []);

	const selectedTableInfo = $derived<TableInfo | null>(
		schema.selectedTable
			? (tables.find(t => t.name === schema.selectedTable) ?? null)
			: null
	);

	return {
		// Workspaces
		get allWorkspaces()    { return allWorkspaces; },
		get active()           { return active; },
		setWorkspaces,
		setActive,

		// Connection
		get connection()       { return connection; },
		setConnection,

		// Schema tree
		get schema()           { return schema; },
		get tables()           { return tables; },
		get enums()            { return enums; },
		get selectedTableInfo(){ return selectedTableInfo; },
		setSchemaLoading,
		setSchemaSnapshot,
		setSchemaError,
		toggleTableExpanded,
		setSelectedTable,
		expandTable,
		collapseAll,
	};
}

export const workspace = createWorkspaceStore();
