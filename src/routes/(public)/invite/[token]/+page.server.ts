import { fail, redirect } from "@sveltejs/kit";
import { ACCOUNT, acceptInvite, isApiError, workspace } from "#lib/api/index.ts";
import { teamsDetailMessage } from "#lib/features/workspace/messages.ts";
import { m } from "#paraglide/messages.js";
import { localizeHref } from "#paraglide/runtime.js";
import type { Actions, PageServerLoad } from "./$types";

// An invitation link (task 33, D8). Nothing runs on load: a mail scanner opening the link must
// not accept it. The person presses "Join workspace", and that POST is the acceptance. Every
// answer sets `no-referrer`, since the token is in the address.

const NO_REFERRER = { "referrer-policy": "no-referrer", "cache-control": "no-store" };

export const load: PageServerLoad = async ({ params, locals, setHeaders }) => {
  setHeaders(NO_REFERRER);
  const user = await locals.session.user();
  return { token: params.token, email: user?.email ?? null };
};

export const actions: Actions = {
  join: async ({ params, locals, setHeaders }) => {
    setHeaders(NO_REFERRER);
    if (!(await locals.session.user()))
      return fail(401, { message: m.invite_page_signed_out(), final: false });
    let workspaceId: string;
    try {
      ({ workspace_id: workspaceId } = await acceptInvite(
        locals.session.client(ACCOUNT),
        params.token
      ));
    } catch (error) {
      const status = isApiError(error) ? error.status : 0;
      if (status === 400) {
        return fail(400, {
          message: teamsDetailMessage(error, "accept") ?? m.invite_page_failed(),
          final: false,
        });
      }
      if (status === 403) return fail(403, { message: m.invite_page_own_account(), final: false });
      if (status === 404) return fail(404, { message: m.invite_page_gone(), final: true });
      return fail(status >= 500 || status === 0 ? 503 : 400, {
        message: m.invite_page_failed(),
        final: false,
      });
    }
    // Mint the new workspace's token now, so the first page there does not wait for it.
    await locals.session.ensure(workspace(workspaceId));
    redirect(303, localizeHref(`/w/${encodeURIComponent(workspaceId)}`));
  },
};
