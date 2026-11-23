import type { Cookies } from "@sveltejs/kit";
import { ACCOUNT, listWorkspaces } from "#lib/api/index.ts";
import { safeNext } from "#lib/features/auth/next.ts";
import { localizeHref } from "#paraglide/runtime.js";
import { COOKIES, type Session } from "./session.ts";

/**
 * Where a person goes after signing in (D5): a valid `next` first; otherwise the workspace they
 * last entered, when it is still in their own list; otherwise `/workspaces`. A failed list read
 * falls back to `/workspaces` rather than guessing, so this never opens a workspace the person
 * may have lost.
 */
export async function landingPath(
  session: Pick<Session, "client">,
  cookies: Pick<Cookies, "get">,
  next: string | null | undefined
): Promise<string> {
  const safe = safeNext(next);
  if (safe) return safe;
  const remembered = cookies.get(COOKIES.lastWorkspace);
  if (remembered) {
    const mine = await listWorkspaces(session.client(ACCOUNT)).catch(() => null);
    if (mine?.some((ws) => ws.id === remembered)) {
      return localizeHref(`/w/${encodeURIComponent(remembered)}`);
    }
  }
  return localizeHref("/workspaces");
}
