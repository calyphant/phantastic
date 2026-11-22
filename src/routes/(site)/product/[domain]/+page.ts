import { error } from "@sveltejs/kit";
import { findDomain } from "#lib/features/site/domains.ts";
import type { PageLoad } from "./$types";

// One page per product domain. A name the site does not have is a plain 404, not an empty page.
export const load: PageLoad = ({ params }) => {
  if (!findDomain(params.domain)) error(404);
  return { domain: params.domain };
};
