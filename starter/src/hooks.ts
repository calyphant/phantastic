import type { Reroute } from "@sveltejs/kit/hooks";
import { deLocalizeUrl } from "./paraglide/runtime";

// Routes are written without the locale prefix; /de/about and /about both reach src/routes/about.
export const reroute: Reroute = (request) => deLocalizeUrl(request.url).pathname;
