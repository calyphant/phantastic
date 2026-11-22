import { goto } from "$app/navigation";
import { page } from "$app/state";

/**
 * Take `?token=` out of the address bar and the history entry once a page has read it into its
 * form, so the one-time token is not left in a URL that can be copied, synced or sent in a
 * referrer (C8, C41). It is a shallow replace: no `load` runs again.
 */
export function dropTokenFromUrl(): void {
  if (!page.url.searchParams.has("token")) return;
  // eslint-disable-next-line svelte/no-navigation-without-resolve -- the same path, without its query
  void goto(page.url.pathname, { replace: true, shallow: true, state: page.state });
}
