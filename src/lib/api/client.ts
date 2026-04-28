// src/lib/api/client.ts
/**
 * Calyphant API — Base Client
 *
 * Responsibilities:
 *  - Attach Authorization header from the in-memory token store
 *  - Parse the Calyphant error envelope and surface a CalyphantError
 *  - Capture every non-4xx (i.e. unexpected) error to Sentry
 *  - Provide typed helpers: get / post / patch / put / del / postForm
 *  - Provide streamSSE() for Server-Sent Event endpoints (returns AsyncGenerator)
 */

import { PUBLIC_API_URL } from '$env/static/public';
import * as Sentry from '@sentry/sveltekit';

// ─── Token store (in-memory; swap for a persistent store if needed) ──────────

let _accessToken: string | null = null;

export function setAccessToken(token: string | null) {
	_accessToken = token;
}

export function getAccessToken(): string | null {
	return _accessToken;
}

// ─── API Error envelope (mirrors backend shape) ───────────────────────────────

export interface ApiErrorDetail {
	error: string;
	code: string;
	detail: Record<string, unknown> | null;
	request_id: string;
}

/**
 * Thrown for every non-2xx response from the Calyphant API.
 *
 * - `status`    HTTP status code
 * - `code`      Machine-readable code from the error envelope (e.g. "RATE_LIMITED")
 * - `message`   Human-readable message — safe to display in the UI
 * - `detail`    Optional structured detail from the backend
 * - `requestId` Backend request ID for support traces
 */
export class CalyphantError extends Error {
	readonly status: number;
	readonly code: string;
	readonly detail: Record<string, unknown> | null;
	readonly requestId: string;

	constructor(status: number, envelope: ApiErrorDetail) {
		super(envelope.error);
		this.name = 'CalyphantError';
		this.status = status;
		this.code = envelope.code;
		this.detail = envelope.detail;
		this.requestId = envelope.request_id;
	}

	/** True for errors the user caused (bad input, auth, forbidden, not found). */
	get isClientError(): boolean {
		return this.status >= 400 && this.status < 500;
	}

	/** True for transient server-side problems worth retrying. */
	get isServerError(): boolean {
		return this.status >= 500;
	}

	/** Convenience: auth errors the caller should handle by redirecting to login. */
	get isAuthError(): boolean {
		return this.status === 401;
	}

	/** Convenience: quota / rate-limit errors. */
	get isRateLimited(): boolean {
		return this.status === 429;
	}
}

// ─── Internal fetch wrapper ───────────────────────────────────────────────────

type HttpMethod = 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';

interface RequestOptions {
	method: HttpMethod;
	path: string;
	body?: unknown;
	formData?: FormData;
	params?: Record<string, string | number | boolean | undefined | null>;
	signal?: AbortSignal;
	/** When true the raw Response is returned (useful for blob/CSV downloads). */
	rawResponse?: boolean;
}

function buildUrl(path: string, params?: RequestOptions['params']): string {
	const base = PUBLIC_API_URL.replace(/\/$/, '');
	const url = new URL(`${base}${path}`);

	if (params) {
		for (const [key, value] of Object.entries(params)) {
			if (value !== undefined && value !== null) {
				url.searchParams.set(key, String(value));
			}
		}
	}

	return url.toString();
}

async function request<T>(options: RequestOptions): Promise<T> {
	const { method, path, body, formData, params, signal, rawResponse } = options;

	const headers: HeadersInit = {};

	if (_accessToken) {
		headers['Authorization'] = `Bearer ${_accessToken}`;
	}

	if (body !== undefined) {
		headers['Content-Type'] = 'application/json';
	}

	const res = await fetch(buildUrl(path, params), {
		method,
		headers,
		body: formData ? formData : body !== undefined ? JSON.stringify(body) : undefined,
		signal
	});

	if (rawResponse) {
		return res as unknown as T;
	}

	// 204 No Content — return null
	if (res.status === 204) {
		return null as unknown as T;
	}

	let json: unknown;
	try {
		json = await res.json();
	} catch {
		// Non-JSON response from an unexpected error
		const err = new CalyphantError(res.status, {
			error: `Unexpected non-JSON response (HTTP ${res.status})`,
			code: 'PARSE_ERROR',
			detail: null,
			request_id: ''
		});
		Sentry.captureException(err, { extra: { path, method, status: res.status } });
		throw err;
	}

	if (!res.ok) {
		const envelope = json as ApiErrorDetail;
		const err = new CalyphantError(res.status, envelope);

		// Only send unexpected server errors to Sentry — client errors (4xx) are
		// expected behaviour and would create noise.
		if (err.isServerError) {
			Sentry.captureException(err, {
				extra: { path, method, status: res.status, requestId: envelope.request_id }
			});
		}

		throw err;
	}

	return json as T;
}

// ─── Public HTTP helpers ──────────────────────────────────────────────────────

export function get<T>(
	path: string,
	params?: RequestOptions['params'],
	signal?: AbortSignal
): Promise<T> {
	return request<T>({ method: 'GET', path, params, signal });
}

export function post<T>(
	path: string,
	body?: unknown,
	signal?: AbortSignal
): Promise<T> {
	return request<T>({ method: 'POST', path, body, signal });
}

export function patch<T>(
	path: string,
	body?: unknown,
	signal?: AbortSignal
): Promise<T> {
	return request<T>({ method: 'PATCH', path, body, signal });
}

export function put<T>(
	path: string,
	body?: unknown,
	signal?: AbortSignal
): Promise<T> {
	return request<T>({ method: 'PUT', path, body, signal });
}

export function del<T>(
	path: string,
	body?: unknown,
	signal?: AbortSignal
): Promise<T> {
	return request<T>({ method: 'DELETE', path, body, signal });
}

export function postForm<T>(
	path: string,
	formData: FormData,
	signal?: AbortSignal
): Promise<T> {
	return request<T>({ method: 'POST', path, formData, signal });
}

// ─── Streaming — async generator over Server-Sent Events ─────────────────────
//
// Usage:
//   const abort = new AbortController();
//   for await (const event of streamSSE<QueryChunk>('/api/v1/query/id/stream', body, abort.signal)) {
//     handle(event);
//   }
//   // abort.abort() to cancel mid-stream

export async function* streamSSE<T>(
	path: string,
	body: unknown,
	signal?: AbortSignal
): AsyncGenerator<T, void, unknown> {
	const headers: HeadersInit = { 'Content-Type': 'application/json' };

	if (_accessToken) {
		headers['Authorization'] = `Bearer ${_accessToken}`;
	}

	const res = await fetch(buildUrl(path), {
		method: 'POST',
		headers,
		body: JSON.stringify(body),
		signal
	});

	if (!res.ok) {
		let envelope: ApiErrorDetail;
		try {
			envelope = (await res.json()) as ApiErrorDetail;
		} catch {
			envelope = {
				error: `Stream request failed (HTTP ${res.status})`,
				code: 'STREAM_ERROR',
				detail: null,
				request_id: ''
			};
		}
		const err = new CalyphantError(res.status, envelope);
		if (err.isServerError) {
			Sentry.captureException(err, { extra: { path, status: res.status } });
		}
		throw err;
	}

	if (!res.body) {
		throw new CalyphantError(500, {
			error: 'Stream response had no body',
			code: 'STREAM_ERROR',
			detail: null,
			request_id: ''
		});
	}

	const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
	let buffer = '';

	try {
		while (true) {
			const { done, value } = await reader.read();
			if (done) break;

			buffer += value;
			const lines = buffer.split('\n');
			buffer = lines.pop() ?? '';

			for (const line of lines) {
				const trimmed = line.trim();
				if (!trimmed.startsWith('data:')) continue;

				const raw = trimmed.slice('data:'.length).trim();
				if (!raw) continue;

				try {
					yield JSON.parse(raw) as T;
				} catch {
					// Malformed SSE frame — skip silently (server may send keep-alives)
				}
			}
		}
	} finally {
		reader.releaseLock();
	}
}

// ─── WebSocket auth URL helper ────────────────────────────────────────────────
//
// WebSocket auth passes the token as a query param (per API spec).

export function wsUrl(path: string): string {
	const httpBase = PUBLIC_API_URL.replace(/\/$/, '');
	const wsBase = httpBase.replace(/^http/, 'ws');
	const url = new URL(`${wsBase}${path}`);

	if (_accessToken) {
		url.searchParams.set('token', _accessToken);
	}

	return url.toString();
}
