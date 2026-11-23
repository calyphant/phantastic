import type { PageServerLoad } from "./$types";

/**
 * A share link arrives here (task 32, D7). Nothing is redeemed on load: a link preview or a mail
 * scanner would otherwise spend one of the link's uses. The page redeems on a press. The token
 * must not leak through the Referer to anything this page loads, hence `no-referrer`.
 */
export const load: PageServerLoad = async ({ params, locals, setHeaders }) => {
  setHeaders({ "referrer-policy": "no-referrer", "cache-control": "no-store" });
  return { token: params.token, signedIn: (await locals.session.user()) !== null };
};
