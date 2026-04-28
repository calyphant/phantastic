/**
 * Client-side layout: passes through server data.
 * Workspace state hydration happens in +layout.svelte via $effect.
 */
export const load = async ({ data }: { data: Record<string, unknown> }) => {
  return data;
};
