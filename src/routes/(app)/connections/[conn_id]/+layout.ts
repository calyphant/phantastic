// src/routes/(app)/connections/[conn_id]/+layout.ts
import type { LayoutLoad } from './$types';

// Data loading happens client-side in the layout component's onMount
// via the workspace store + API. This file exists so SvelteKit
// recognises the route and generates correct $types.
export const load: LayoutLoad = async ({ params }) => {
	return {
		conn_id: params.conn_id,
	};
};
