import { redirect } from "@sveltejs/kit";
import type { PageServerLoad } from "./$types";

export const load: PageServerLoad = async ({ params, url }) => {
  throw redirect(308, `/w/${params.workspaceSlug}/settings/migrations/promotion${url.search}`);
};
