import { describe, expect, it } from "vitest";
import { workspace } from "#lib/api/index.ts";
import { areaKey } from "#lib/features/query/keys.ts";
import { workspaceKeys } from "./keys.ts";

// Every workspace key starts with its workspace, and the ones a socket event must refresh sit
// under the prefixes the invalidation map targets (task 10, verification 56).

const ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const OTHER = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const startsWith = (key: readonly unknown[], prefix: readonly unknown[]) =>
  prefix.every((part, i) => key[i] === part);

describe("workspaceKeys", () => {
  it("scopes every key to its workspace", () => {
    for (const [name, build] of Object.entries(workspaceKeys)) {
      const key = (build as (id: string, ...rest: never[]) => readonly unknown[])(ID);
      expect(key[0], name).toBe(areaKey(workspace(ID))[0]);
      const other = (build as (id: string, ...rest: never[]) => readonly unknown[])(OTHER);
      expect(other[0], name).not.toBe(key[0]);
    }
  });

  it.each([
    [workspaceKeys.board(ID, "summary"), ["workspace", "board"]],
    [workspaceKeys.members(ID), ["workspace", "members"]],
    [workspaceKeys.invites(ID), ["workspace", "members"]],
    [workspaceKeys.shareLinks(ID), ["workspace", "share-links"]],
    [workspaceKeys.detail(ID), ["workspace", "detail"]],
    [workspaceKeys.defaultSchema(ID), ["workspace", "detail"]],
  ] as const)("%j sits under the invalidation target %j", (key, [area, resource]) => {
    expect(startsWith(key, areaKey(workspace(ID), area, resource))).toBe(true);
  });

  it("keys each audit filter set apart", () => {
    expect(workspaceKeys.audit(ID, { action: "connection.create" })).not.toEqual(
      workspaceKeys.audit(ID)
    );
  });
});
