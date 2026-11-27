import { localizeHref } from "#paraglide/runtime.js";

// The pages that exist in this build, read from the route tree itself. A link the shell offers is
// shown only when its page is here, so no menu, breadcrumb or switcher can lead to a 404, and a
// page shows up in the navigation in the same change that adds it (archive entry
// `nav-links-to-pages-that-do-not-exist.md`). Only the file names are read: the modules load when
// SvelteKit routes to them, as they would anyway.
const PAGE_FILES = Object.keys(import.meta.glob("/src/routes/**/+page.svelte"));

/** A SvelteKit route id, such as `/w/[workspaceId]/connections` or `/(account)/workspaces`. */
export type RouteId = `/${string}`;

/** `/src/routes/(account)/workspaces/+page.svelte` becomes `/(account)/workspaces`. */
export function routeIdOf(file: string): RouteId {
  const id = file.replace(/^\/src\/routes/, "").replace(/\/\+page\.svelte$/, "");
  return (id === "" ? "/" : id) as RouteId;
}

const PAGES: ReadonlySet<RouteId> = new Set(PAGE_FILES.map(routeIdOf));

/** Whether this build has a page at the route. */
export const pageExists = (route: RouteId, pages: ReadonlySet<RouteId> = PAGES): boolean =>
  pages.has(route);

/**
 * The path of a route with its parameters filled in, groups removed and the locale applied:
 * `/w/[workspaceId]/c/[connectionId]` with both ids becomes `/w/<id>/c/<id>`. A parameter that is
 * missing throws, because a link with a hole in it would be a 404 by another name.
 */
export function pathOf(
  route: RouteId,
  params: Readonly<Record<string, string | undefined>>
): string {
  const path = route.replace(/\/\([^)]+\)/g, "").replace(/\[([^\]]+)\]/g, (_, segment: string) => {
    // `[format=format]` names the parameter `format`; what follows `=` is its matcher.
    const name = segment.split("=")[0];
    const value = params[name];
    if (!value) throw new Error(`missing route parameter "${name}" for ${route}`);
    return encodeURIComponent(value);
  });
  return localizeHref(path === "" ? "/" : path);
}
