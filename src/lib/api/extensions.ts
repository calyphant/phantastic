// src/lib/api/extensions.ts
/**
 * Calyphant API — Extensions
 *
 * Covers:
 *  - GET /api/v1/extensions/:conn_id
 *  - GET /api/v1/extensions/:conn_id/installed
 *  - GET /api/v1/extensions/:conn_id/:name
 *  - POST /api/v1/extensions/:conn_id/enable
 *  - DELETE /api/v1/extensions/:conn_id/:name
 */

import { get, post, del } from './client.ts';

export type ExtensionCategory =
	| 'ai'
	| 'data_types'
	| 'geospatial'
	| 'language'
	| 'monitoring'
	| 'performance'
	| 'search'
	| 'security'
	| 'time_series'
	| 'utility'
	| 'other';

export interface Extension {
	name: string;
	display_name: string;
	description: string;
	category: ExtensionCategory;
	default_version: string;
	installed_version: string | null;
	installed: boolean;
	adds_types: string[];
	adds_functions: string[];
	adds_index_methods: string[];
	requires_superuser: boolean;
	docs_url: string | null;
	install_count: number;
	is_curated: boolean;
	metadata_source: string;
}

export interface ExtensionListResponse {
	extensions: Extension[];
	installed_count: number;
	total_available: number;
	unknown_count: number;
}

/** List all available extensions with install status and catalogue metadata. */
export function listExtensions(connection_id: string): Promise<ExtensionListResponse> {
	return get<ExtensionListResponse>(`/api/v1/extensions/${connection_id}`);
}

export interface InstalledExtensionsResponse {
	extensions: Extension[];
	count: number;
}

/** List only installed extensions. */
export function listInstalledExtensions(
	connection_id: string
): Promise<InstalledExtensionsResponse> {
	return get<InstalledExtensionsResponse>(`/api/v1/extensions/${connection_id}/installed`);
}

/** Get detailed metadata for a single extension. Performs inline enrichment if stale. */
export function getExtension(connection_id: string, extension_name: string): Promise<Extension> {
	return get<Extension>(`/api/v1/extensions/${connection_id}/${extension_name}`);
}

export interface EnableExtensionInput {
	name: string;
	schema_name?: string;
}

/** Install an extension (CREATE EXTENSION IF NOT EXISTS). */
export function enableExtension(
	connection_id: string,
	input: EnableExtensionInput
): Promise<Extension> {
	return post<Extension>(`/api/v1/extensions/${connection_id}/enable`, input);
}

export interface DisableExtensionInput {
	cascade?: boolean;
}

export interface DisableExtensionResponse {
	message: string;
}

/** Uninstall an extension (DROP EXTENSION IF EXISTS). */
export function disableExtension(
	connection_id: string,
	extension_name: string,
	input: DisableExtensionInput = {}
): Promise<DisableExtensionResponse> {
	return del<DisableExtensionResponse>(
		`/api/v1/extensions/${connection_id}/${extension_name}`,
		input
	);
}
