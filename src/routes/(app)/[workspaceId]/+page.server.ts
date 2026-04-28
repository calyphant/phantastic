import type { ServerLoadEvent } from '@sveltejs/kit';
import { redirect } from '@sveltejs/kit';

/** Fast redirect: bare /[workspaceId] → /[workspaceId]/overview */
export const load = async ({ params }: ServerLoadEvent) => {
  const workspaceId = params.workspaceId as string;
  redirect(303, `/${workspaceId}/overview`);
};
