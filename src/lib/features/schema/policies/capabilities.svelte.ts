import { createQuery } from "@tanstack/svelte-query";
import { browserClient, getPolicyCapabilities, type Scope } from "#lib/api/index.ts";
import { schemaKeys } from "../keys.ts";

/**
 * `GET /schema/policy-capabilities`, read once per session (D21): the server's contract does not
 * change while the console runs, so every policy editor shares the one answer.
 */
export function policyCapabilities(scope: () => Scope) {
  return createQuery(() => ({
    queryKey: schemaKeys.policyCapabilities(scope()),
    queryFn: ({ signal }) => getPolicyCapabilities(browserClient(scope()), signal),
    staleTime: Infinity,
  }));
}
