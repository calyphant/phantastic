import { describe, expect, it } from "vitest";
import { workspaceKeys } from "#lib/features/workspace/keys.ts";
import { connectionsKeys } from "./keys.ts";

const WS = "11111111-1111-4111-8111-111111111111";

describe("connectionsKeys", () => {
  it("scopes every key to the workspace under the connections area", () => {
    expect(connectionsKeys.list(WS).slice(1, 3)).toEqual(["connections", "list"]);
    expect(connectionsKeys.detail(WS, "c1")).toEqual([
      connectionsKeys.list(WS)[0],
      "connections",
      "detail",
      "c1",
    ]);
  });

  it("shares the board's summary key for attention", () => {
    expect(connectionsKeys.attention(WS)).toEqual(workspaceKeys.board(WS, "summary"));
  });
});
