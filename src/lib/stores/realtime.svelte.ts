// src/lib/stores/realtime.svelte.ts
/**
 * Realtime Store
 *
 * Manages the WorkspaceRealtime WebSocket lifecycle.
 * Automatically connects when a workspace is active and
 * tears down when switching workspaces or logging out.
 *
 * Also provides reactive state for connection status
 * so the UI can show a connectivity indicator.
 *
 * Usage:
 *   import { realtime } from '$lib/stores/realtime.svelte';
 *   realtime.connect('workspace-id')
 *   realtime.isConnected    // boolean
 *   realtime.on('schema_changed', handler)
 *   realtime.disconnect()
 */

import { WorkspaceRealtime } from '$lib/api/realtime';
import type { WorkspaceEvent, WorkspaceEventKind } from '$lib/api/realtime';
import { SvelteMap } from 'svelte/reactivity';

type AnyEventHandler = (event: WorkspaceEvent) => void;

function createRealtimeStore() {
	let client        = $state<WorkspaceRealtime | null>(null);
	let isConnected   = $state(false);
	let isConnecting  = $state(false);
	let workspaceId   = $state<string | null>(null);
	let retryCount    = $state(0);
	let lastError     = $state<string | null>(null);

	// Pending event handlers to re-attach after reconnect
	const handlers: Map<string, AnyEventHandler[]> = new SvelteMap();

	function connect(wsId: string) {
		if (workspaceId === wsId && isConnected) return;

		// Tear down existing connection 
		disconnect();

		workspaceId  = wsId;
		isConnecting = true;
		lastError    = null;

		const instance = new WorkspaceRealtime(wsId, {
			maxRetries: 8,
			baseDelay:  1000,
			maxDelay:   30000,
		});

		instance.on('connected', () => {
			isConnected  = true;
			isConnecting = false;
			retryCount   = 0;
			lastError    = null;
		});

		instance.on('disconnected', (code, _reason) => {
			isConnected  = false;
			isConnecting = code !== 1000; // 1000 = clean close, no retry
			if (code === 4001 || code === 4003) {
				lastError = 'Authentication error. Please log in again.';
			}
		});

		instance.on('error', () => {
			lastError = 'WebSocket error. Reconnecting…';
		});

		// Re-attach any handlers registered before connect() was called
		for (const [event, fns] of handlers.entries()) {
			for (const fn of fns) {
				instance.on(event as WorkspaceEventKind | '*', fn as never);
			}
		}

		instance.connect();
		client = instance;
	}

	function disconnect() {
		if (client) {
			client.disconnect();
			client       = null;
			isConnected  = false;
			isConnecting = false;
			workspaceId  = null;
		}
	}

	/**
	 * Subscribe to a workspace event.
	 * Safe to call before connect() — handlers are buffered and attached on connect.
	 */
	function on<K extends WorkspaceEventKind | '*'>(
		event: K,
		handler: K extends '*'
			? (e: WorkspaceEvent) => void
			: (e: Extract<WorkspaceEvent, { event: K }>) => void
	): () => void {
		// Register in buffer
		const existing = handlers.get(event) ?? [];
		existing.push(handler as AnyEventHandler);
		handlers.set(event, existing);

		// Attach to live client if already connected
		if (client) {
			client.on(event as WorkspaceEventKind, handler as never);
		}

		// Return unsubscribe function
		return () => off(event, handler as AnyEventHandler);
	}

	function off(event: string, handler: AnyEventHandler) {
		const existing = handlers.get(event) ?? [];
		const idx = existing.indexOf(handler);
		if (idx !== -1) existing.splice(idx, 1);
		if (client) {
			client.off(event as WorkspaceEventKind, handler as never);
		}
	}

	return {
		get isConnected()  { return isConnected; },
		get isConnecting() { return isConnecting; },
		get workspaceId()  { return workspaceId; },
		get retryCount()   { return retryCount; },
		get lastError()    { return lastError; },
		connect,
		disconnect,
		on,
		off,
	};
}

export const realtime = createRealtimeStore();
