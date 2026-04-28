// src/routes/(app)/w/[workspaceSlug]/+layout.server.ts
import { redirect, error } from "@sveltejs/kit";
import type { LayoutServerLoad } from "./$types";

export const load: LayoutServerLoad = async ({ params, locals, fetch }) => {
  if (!locals.user) redirect(302, "/login");

  // Load workspaces to find this one by slug
  const res = await fetch("/api/teams/workspaces", {
    headers: { Authorization: `Bearer ${locals.accessToken}` },
  });

  if (!res.ok) redirect(302, "/workspaces");

  const data = await res.json();
  const workspace = (data.workspaces ?? []).find(
    (w: { slug: string }) => w.slug === params.workspaceSlug
  );

  if (!workspace) {
    error(404, "Workspace not found or you don't have access.");
  }

  return {
    workspace,
    user: locals.user,
  };
};