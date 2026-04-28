import type { LayoutLoad } from './$types';

/**
 * Client-side layout: pass through data from +layout.server.ts.
 */
export const load: LayoutLoad = async ({ data }) => {
  return data;
};
