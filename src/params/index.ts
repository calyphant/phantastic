import { defineParams } from "@sveltejs/kit/params";
import { format } from "./format.ts";

// Every route parameter matcher (SvelteKit 3 reads them from this one entry).
export const params = defineParams({ format });
