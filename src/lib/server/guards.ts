import { error, redirect } from "@sveltejs/kit";
import { m } from "#paraglide/messages.js";
import { localizeHref } from "#paraglide/runtime.js";
import { type NoticeCode } from "#lib/notices.ts";
import type { Cookies } from "@sveltejs/kit";
import { setNotice } from "./notice.ts";

// What the layout guards share (foundations.md, F13). Every guard runs in a server `load`, so the
// browser never decides who may see a page.

/**
 * Send a signed-out visitor to sign in, carrying where they were going. Only the path and query
 * travel, never an origin, so `next` cannot point off the site. Leading slashes collapse to one: a
 * request for `//evil.example/workspaces` has that pathname, and `//evil.example/...` as a redirect
 * target is another site.
 */
export function toLogin(url: URL): never {
  const next = `/${url.pathname.replace(/^[/\\]+/, "")}${url.search}`;
  redirect(303, localizeHref(`/login?next=${encodeURIComponent(next)}`));
}

/** Move the person to `path` and say why on the next page, once (task 63). */
export function away(cookies: Cookies, path: string, notice: NoticeCode): never {
  setNotice(cookies, notice);
  redirect(303, localizeHref(path));
}

/** The API could not be reached or answered with a failure that says nothing about access. */
export function unavailable(): never {
  error(503, m.error_network());
}
