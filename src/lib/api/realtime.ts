// src/lib/api/realtime.ts
/**
 * Calyphant API — Real-time (WebSocket)
 *
 * WS /api/v1/teams/workspaces/:workspace_id/ws?token=<access_token>
 *
 * Provides a typed event emitter over the workspace WebSocket connection.
 * Handles:
 *  - Automatic reconnection with exponential backoff
 *  - 30-second ping/pong keepalive
 *  - Typed event payloads for all documented event kinds
 *  - Clean teardown via disconnect()
 */

import { wsUrl } from './client.ts';

// ─── Event types ──────────────────────────────────────────────────────────────

export type SchemaChangeKind =
	| 'table_created'
	| 'table_renamed'
	| 'table_dropped'
	| 'column_added'
	| 'column_altered'
	| 'column_dropped'
	| 'index_created'
	| 'index_dropped'
	| 'fk_added'
	| 'check_constraint_added'
	| 'unique_constraint_added'
	| 'constraint_dropped'
	| 'enum_created'
	| 'enum_value_added'
	| 'enum_value_renamed'
	| 'enum_dropped'
	| 'table_comment_set'
	| 'column_comment_set';

export interface SchemaChangedEvent {
	event: 'schema_changed';
	connection_id: string;
	change_kind: SchemaChangeKind;
	object_name: string;
	table_name: string | null;
}

export interface MigrationAppliedEvent {
	event: 'migration_applied';
	connection_id: string;
	migration_version: string;
	migration_label: string;
}

export interface MigrationRolledBackEvent {
	event: 'migration_rolled_back';
	connection_id: string;
	migration_version: string;
	migration_label: string;
}

export interface MigrationFailedEvent {
	event: 'migration_failed';
	connection_id: string;
	migration_version: string;
	migration_label: string;
	error: string;
}

export interface MemberJoinedEvent {
	event: 'member_joined';
	user_id: string;
	role: string;
}

export interface MemberLeftEvent {
	event: 'member_left';
	user_id: string;
}

export interface WorkspaceDeletedEvent {
	event: 'workspace_deleted';
	workspace_id: string;
}

export interface LockHolder {
	user_id: string;
	user_email: string;
	claimed_at: string;
}

export interface RowLockClaimedEvent {
	event: 'row_lock_claimed';
	connection_id: string;
	schema: string;
	table: string;
	pk_value: string;
	holder: LockHolder;
}

export interface RowLockReleasedEvent {
	event: 'row_lock_released';
	connection_id: string;
	schema: string;
	table: string;
	pk_value: string;
	holder: null;
}

export type WorkspaceEvent =
	| SchemaChangedEvent
	| MigrationAppliedEvent
	| MigrationRolledBackEvent
	| MigrationFailedEvent
	| MemberJoinedEvent
	| MemberLeftEvent
	| WorkspaceDeletedEvent
	| RowLockClaimedEvent
	| RowLockReleasedEvent;

export type WorkspaceEventKind = WorkspaceEvent['event'];

// ─── Event listener map ───────────────────────────────────────────────────────

type EventListenerMap = {
	[K in WorkspaceEventKind]: ((event: Extract<WorkspaceEvent, { event: K }>) => void)[];
} & {
	'*': ((event: WorkspaceEvent) => void)[];
	connected: (() => void)[];
	disconnected: ((code: number, reason: string) => void)[];
	error: ((err: Event) => void)[];
};

// ─── Reconnect config ─────────────────────────────────────────────────────────

interface RealtimeConfig {
	/** Max reconnection attempts before giving up. Default: 8. */
	maxRetries?: number;
	/** Base delay in ms for exponential backoff. Default: 1000. */
	baseDelay?: number;
	/** Max delay cap in ms. Default: 30000. */
	maxDelay?: number;
}

// ─── WorkspaceRealtime ────────────────────────────────────────────────────────

/**
 * Typed WebSocket client for a single workspace.
 *
 * @example
 * ```ts
 * const ws = new WorkspaceRealtime('workspace-uuid');
 *
 * ws.on('schema_changed', (e) => console.log('Schema changed:', e.change_kind));
 * ws.on('migration_applied', (e) => showToast(`Migration ${e.migration_label} applied`));
 * ws.on('connected', () => console.log('Realtime connected'));
 *
 * ws.connect();
 *
 * // Later:
 * ws.disconnect();
 * ```
 */
export class WorkspaceRealtime {
	private readonly workspaceId: string;
	private readonly config: Required<RealtimeConfig>;

	private socket: WebSocket | null = null;
	private retryCount = 0;
	private retryTimer: ReturnType<typeof setTimeout> | null = null;
	private pingTimer: ReturnType<typeof setInterval> | null = null;
	private destroyed = false;

	private listeners: Partial<EventListenerMap> = {};

	constructor(workspaceId: string, config: RealtimeConfig = {}) {
		this.workspaceId = workspaceId;
		this.config = {
			maxRetries: config.maxRetries ?? 8,
			baseDelay: config.baseDelay ?? 1000,
			maxDelay: config.maxDelay ?? 30000
		};
	}

	// ─── Event subscription ─────────────────────────────────────────────────

	on<K extends keyof EventListenerMap>(
		event: K,
		listener: EventListenerMap[K][number]
	): this {
		if (!this.listeners[event]) {
			// eslint-disable-next-line @typescript-eslint/no-explicit-any
			(this.listeners as any)[event] = [];
		}
		// eslint-disable-next-line @typescript-eslint/no-explicit-any
		(this.listeners[event] as any[]).push(listener);
		return this;
	}

	off<K extends keyof EventListenerMap>(
		event: K,
		listener: EventListenerMap[K][number]
	): this {
		const arr = this.listeners[event] as unknown[] | undefined;
		if (arr) {
			const idx = arr.indexOf(listener);
			if (idx !== -1) arr.splice(idx, 1);
		}
		return this;
	}

	private emit<K extends WorkspaceEventKind>(
		kind: K,
		payload: Extract<WorkspaceEvent, { event: K }>
	): void {
		const specific = this.listeners[kind] as
			| ((e: Extract<WorkspaceEvent, { event: K }>) => void)[]
			| undefined;
		specific?.forEach((fn) => fn(payload));

		const wildcard = this.listeners['*'] as ((e: WorkspaceEvent) => void)[] | undefined;
		wildcard?.forEach((fn) => fn(payload));
	}

	private emitLifecycle<K extends 'connected' | 'disconnected' | 'error'>(
		event: K,
		...args: Parameters<EventListenerMap[K][number]>
	): void {
		const arr = this.listeners[event] as ((...a: unknown[]) => void)[] | undefined;
		arr?.forEach((fn) => fn(...args));
	}

	// ─── Connection lifecycle ───────────────────────────────────────────────

	connect(): void {
		if (this.destroyed) return;
		this.openSocket();
	}

	disconnect(): void {
		this.destroyed = true;
		this.clearTimers();
		this.socket?.close(1000, 'Client disconnected');
		this.socket = null;
	}

	get isConnected(): boolean {
		return this.socket?.readyState === WebSocket.OPEN;
	}

	private openSocket(): void {
		const url = wsUrl(`/api/v1/teams/workspaces/${this.workspaceId}/ws`);
		const socket = new WebSocket(url);
		this.socket = socket;

		socket.onopen = () => {
			this.retryCount = 0;
			this.startPing();
			this.emitLifecycle('connected');
		};

		socket.onmessage = (msg) => {
			try {
				const data = JSON.parse(msg.data as string);

				if (data.type === 'pong') return; // keepalive response

				const payload = data as WorkspaceEvent;
				if (payload.event) {
					this.emit(payload.event, payload as never);
				}
			} catch {
				// Malformed frame — ignore
			}
		};

		socket.onerror = (err) => {
			this.emitLifecycle('error', err);
		};

		socket.onclose = (ev) => {
			this.clearPing();
			this.emitLifecycle('disconnected', ev.code, ev.reason);

			// 4001 / 4003 = auth errors — do not retry
			if (ev.code === 4001 || ev.code === 4003) return;
			if (this.destroyed) return;

			this.scheduleReconnect();
		};
	}

	private scheduleReconnect(): void {
		if (this.retryCount >= this.config.maxRetries) return;

		const delay = Math.min(
			this.config.baseDelay * 2 ** this.retryCount,
			this.config.maxDelay
		);

		this.retryTimer = setTimeout(() => {
			if (!this.destroyed) {
				this.retryCount++;
				this.openSocket();
			}
		}, delay);
	}

	private startPing(): void {
		this.pingTimer = setInterval(() => {
			if (this.socket?.readyState === WebSocket.OPEN) {
				this.socket.send(JSON.stringify({ type: 'ping' }));
			}
		}, 30_000);
	}

	private clearPing(): void {
		if (this.pingTimer !== null) {
			clearInterval(this.pingTimer);
			this.pingTimer = null;
		}
	}

	private clearTimers(): void {
		this.clearPing();
		if (this.retryTimer !== null) {
			clearTimeout(this.retryTimer);
			this.retryTimer = null;
		}
	}
}
