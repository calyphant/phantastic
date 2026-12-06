import type { ComponentProps } from "svelte";
import type { ConnectionResponse } from "#lib/api/index.ts";
import type TableStructure from "#lib/features/schema/table/TableStructure.svelte";
import { readWriteConnection } from "./api/fixtures/connections.ts";
import { workspaces } from "./api/fixtures/teams.ts";

// The props the Schema page's table route hands `TableStructure`, for the tab specs: an owner on
// a read-write connection unless a spec says otherwise, and no seeds, so the tabs read through
// the mocked API as the page does after a client navigation.

type Props = ComponentProps<typeof TableStructure>;

export function structureOf(
  table: string,
  extra: Partial<Props> & { connection?: ConnectionResponse } = {}
): Props {
  return {
    workspaceId: workspaces.owner.id,
    connection: readWriteConnection,
    role: "owner",
    guest: false,
    impersonating: false,
    schema: "public",
    table,
    seed: null,
    sensitiveSeed: null,
    ...extra,
  };
}

/** The Schema page's address for `table`, with `?tab=` when given. */
export function tablePageOf(table: string, tab?: string, schema = "public"): string {
  const path = `/w/${workspaces.owner.id}/c/${readWriteConnection.id}/schema/${schema}/tables/${table}`;
  return tab ? `${path}?tab=${tab}` : path;
}
