import { redirect } from "@sveltejs/kit";
import { localizeHref } from "#paraglide/runtime.js";
import type { PageServerLoad } from "./$types";

/** `settings` is a section, not a page: it opens on its first tab (task 35). */
export const load: PageServerLoad = ({ params }) => {
  redirect(307, localizeHref(`/w/${encodeURIComponent(params.workspaceId)}/settings/general`));
};
