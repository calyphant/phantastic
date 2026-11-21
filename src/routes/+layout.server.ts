import { takeNotice } from "#lib/server/notice.ts";
import type { LayoutServerLoad } from "./$types";

export const load: LayoutServerLoad = ({ cookies }) => ({
  /** A one-shot notice code set before a redirect (task 63); the layout shows it as a toast. */
  notice: takeNotice(cookies),
});
