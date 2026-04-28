// src/lib/stores/schemaCache.svelte.ts
/**
 * Schema Cache — Stale-While-Revalidate (SWR) Cache for Table Introspection
 *
 * This store eliminates redundant network calls by:
 *  1. Instantly serving cached table metadata from the workspace snapshot (Light)
 *  2. Lazily fetching heavy metadata (indexes, constraints) only when needed
 *  3. Deduplicating in-flight requests so concurrent callers share one promise
 *  4. Auto-invalidating after DDL mutations
 *
 * Usage:
 *   import { schemaCache } from '$lib/stores/schemaCache.svelte';
 *
 *   // Fast: returns cached or workspace data instantly, revalidates in background
 *   const info = await schemaCache.getTableInfo(connId, tableName, schemaName);
 *
 *   // Invalidate after ALTER/DROP/CREATE:
 *   schemaCache.invalidateTable(connId, tableName);
 *   schemaCache.invalidateAll(connId);
 */

import { getTable, getSchemaSnapshot, type TableInfo } from '$lib/api/schema';
import { workspace } from './workspace.svelte';
import { SvelteMap } from 'svelte/reactivity';

// ── Per-table cache entry ─────────────────────────────────────────────────────

interface CacheEntry {
	data: TableInfo;
	fetchedAt: number;    // Date.now() when heavy introspection completed
	isHeavy: boolean;     // true = full getTable() result; false = lightweight snapshot
}

// ── Cache TTL ─────────────────────────────────────────────────────────────────

/** How long a heavy introspection result is considered "fresh" (ms). */
const HEAVY_TTL_MS = 60_000;  // 1 minute

/** How long before we silently re-fetch in the background (ms). */
const STALE_TTL_MS = 15_000;  // 15 seconds

// ── Store ─────────────────────────────────────────────────────────────────────

function createSchemaCache() {
	// Map<"connId::schemaName::tableName", CacheEntry>
	const cache = new SvelteMap<string, CacheEntry>();

	// In-flight request dedup — Map<cacheKey, Promise<TableInfo | null>>
	const inflight = new SvelteMap<string, Promise<TableInfo | null>>();

	function cacheKey(connId: string, tableName: string, schemaName = 'public'): string {
		return `${connId}::${schemaName}::${tableName}`;
	}

	// ── Lightweight lookup from global workspace snapshot ─────────────

	function getFromSnapshot(tableName: string, schemaName = 'public'): TableInfo | null {
		const snapshot = workspace.schema.snapshot;
		if (!snapshot) return null;
		return snapshot.tables.find(t => t.name === tableName && t.schema === schemaName) ?? null;
	}

	// ── Core: getTableInfo (SWR) ──────────────────────────────────────

	/**
	 * Returns TableInfo as fast as possible:
	 *  1. If we have a heavy cache hit that's still fresh → return it (0ms)
	 *  2. If we have any cache hit (light or stale heavy) → return it AND
	 *     fire a background revalidation
	 *  3. If no cache → try workspace snapshot as light fallback, then fetch heavy
	 *
	 * @param connId      Connection UUID
	 * @param tableName   Table name
	 * @param schemaName  Schema name (default: 'public')
	 * @param forceRefresh If true, always fetch fresh from backend
	 */
	async function getTableInfo(
		connId: string,
		tableName: string,
		schemaName = 'public',
		forceRefresh = false
	): Promise<TableInfo | null> {
		const key = cacheKey(connId, tableName, schemaName);
		const now = Date.now();

		// 1. Check cache
		const cached = cache.get(key);

		if (cached && !forceRefresh) {
			const age = now - cached.fetchedAt;

			// Fresh heavy cache → instant return, no network
			if (cached.isHeavy && age < STALE_TTL_MS) {
				return cached.data;
			}

			// Stale but usable → return cached, silently revalidate
			if (age < HEAVY_TTL_MS) {
				// Fire background revalidation (no await)
				revalidate(connId, tableName, schemaName);
				return cached.data;
			}
		}

		// 2. No usable cache — try lightweight snapshot
		if (!cached && !forceRefresh) {
			const light = getFromSnapshot(tableName, schemaName);
			if (light) {
				// Store as light cache entry
				cache.set(key, { data: light, fetchedAt: now, isHeavy: false });

				// Fire heavy fetch in background
				revalidate(connId, tableName, schemaName);
				return light;
			}
		}

		// 3. Nothing cached at all — must await heavy fetch
		return fetchHeavy(connId, tableName, schemaName);
	}

	// ── Heavy fetch with dedup ────────────────────────────────────────

	async function fetchHeavy(
		connId: string,
		tableName: string,
		schemaName: string
	): Promise<TableInfo | null> {
		const key = cacheKey(connId, tableName, schemaName);

		// Dedup: if another caller is already fetching this exact table, share the promise
		const existing = inflight.get(key);
		if (existing) return existing;

		const promise = getTable(connId, tableName, schemaName)
			.then(info => {
				cache.set(key, { data: info, fetchedAt: Date.now(), isHeavy: true });
				inflight.delete(key);
				return info;
			})
			.catch(() => {
				inflight.delete(key);
				// Return whatever we had cached, or null
				return cache.get(key)?.data ?? null;
			});

		inflight.set(key, promise);
		return promise;
	}

	// ── Silent background revalidation ────────────────────────────────

	function revalidate(connId: string, tableName: string, schemaName: string) {
		const key = cacheKey(connId, tableName, schemaName);
		// Don't double-revalidate
		if (inflight.has(key)) return;

		const promise = getTable(connId, tableName, schemaName)
			.then(info => {
				cache.set(key, { data: info, fetchedAt: Date.now(), isHeavy: true });
				inflight.delete(key);
				return info;
			})
			.catch(() => {
				inflight.delete(key);
				return cache.get(key)?.data ?? null;
			});

		inflight.set(key, promise);
	}

	// ── Invalidation ──────────────────────────────────────────────────

	/** Invalidate a single table's cache (after ALTER/DROP column, etc). */
	function invalidateTable(connId: string, tableName: string, schemaName = 'public') {
		const key = cacheKey(connId, tableName, schemaName);
		cache.delete(key);
		inflight.delete(key);
	}

	/** Invalidate all cached tables for a connection (after CREATE/DROP TABLE). */
	function invalidateAll(connId: string) {
		for (const key of [...cache.keys()]) {
			if (key.startsWith(`${connId}::`)) {
				cache.delete(key);
			}
		}
		for (const key of [...inflight.keys()]) {
			if (key.startsWith(`${connId}::`)) {
				inflight.delete(key);
			}
		}
	}

	/**
	 * Invalidate + refresh: useful after DDL mutations.
	 * Clears local cache, fetches fresh heavy data, AND refreshes the global workspace snapshot.
	 */
	async function invalidateAndRefresh(connId: string, tableName: string, schemaName = 'public') {
		invalidateTable(connId, tableName, schemaName);

		// Refresh both the per-table cache AND the global snapshot in parallel
		await Promise.all([
			fetchHeavy(connId, tableName, schemaName),
			refreshWorkspaceSnapshot(connId),
		]);
	}

	/** Refresh the global workspace snapshot (sidebar tree, lightweight cache). */
	async function refreshWorkspaceSnapshot(connId: string) {
		try {
			const snapshot = await getSchemaSnapshot(connId);
			workspace.setSchemaSnapshot(snapshot);
		} catch { /* silent */ }
	}

	// ── Preload: warm the cache for a table before user navigates ─────

	/** Pre-warm the cache for a table (e.g., on sidebar hover). */
	function preload(connId: string, tableName: string, schemaName = 'public') {
		const key = cacheKey(connId, tableName, schemaName);
		const cached = cache.get(key);

		// Already have heavy data or already fetching
		if ((cached?.isHeavy) || inflight.has(key)) return;

		// Start a non-blocking fetch
		revalidate(connId, tableName, schemaName);
	}

	// ── Stats (for debugging) ─────────────────────────────────────────

	function stats() {
		return {
			cacheSize: cache.size,
			inflightSize: inflight.size,
			entries: [...cache.entries()].map(([key, entry]) => ({
				key,
				isHeavy: entry.isHeavy,
				ageMs: Date.now() - entry.fetchedAt,
			})),
		};
	}

	return {
		getTableInfo,
		invalidateTable,
		invalidateAll,
		invalidateAndRefresh,
		refreshWorkspaceSnapshot,
		preload,
		stats,
	};
}

export const schemaCache = createSchemaCache();
