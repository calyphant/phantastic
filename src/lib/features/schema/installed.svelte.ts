import { createQuery } from "@tanstack/svelte-query";
import { browserClient, listExtensions, workspace } from "#lib/api/index.ts";
import { extensionsKeys } from "./keys.ts";

// Which extensions the connection has installed, for the type picker and the index methods
// (D15, D17): a type or method whose extension is missing says so and links to Extensions.
// `null` while loading or when the catalogue cannot be read: then nothing is marked missing,
// since the preview's `extensions_required` says the same from the server.

export function installedExtensions(workspaceId: () => string, connectionId: () => string) {
  const query = createQuery(() => ({
    queryKey: extensionsKeys.list(workspace(workspaceId()), connectionId()),
    queryFn: ({ signal }) =>
      listExtensions(browserClient(workspace(workspaceId())), connectionId(), signal),
  }));
  const installed = $derived(
    query.data
      ? // eslint-disable-next-line svelte/prefer-svelte-reactivity -- rebuilt whole from each answer, never mutated
        new Set(query.data.extensions.filter((e) => e.installed).map((e) => e.name))
      : null
  );
  return {
    get current(): ReadonlySet<string> | null {
      return installed;
    },
  };
}
