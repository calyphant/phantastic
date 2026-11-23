import { error } from "@sveltejs/kit";
import type { LayoutServerLoad } from "./$types";

/** Settings are for members: a share-link guest has none to see (nav: memberOnly). */
export const load: LayoutServerLoad = async ({ parent }) => {
  const { access } = await parent();
  if (access === "guest") error(404);
};
