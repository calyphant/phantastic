/**
 * src/lib/utils/api.ts
 *
 * Legacy compatibility shim.
 *
 * All existing component code imports `apiRequest` from here. This file
 * re-exports it from the new transport layer so nothing breaks.
 *
 * New code should import directly from '$lib/api':
 *   import { connections, schema, errors } from '$lib/api';
 */

export { apiRequest } from "$lib/api/transport.js";
