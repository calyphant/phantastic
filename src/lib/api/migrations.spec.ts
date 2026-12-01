import { describe, expect, it } from "vitest";
import { createApiClient, getGovernancePolicy } from "#lib/api/index.ts";
import { governancePolicy } from "#lib/testing/api/fixtures/schema.ts";
import { CONNECTION_ID } from "#lib/testing/api/fixtures/tables.ts";
import { workspaces } from "#lib/testing/api/fixtures/teams.ts";
import { handle, op } from "#lib/testing/api/handlers.ts";
import { server } from "#lib/testing/api/server.ts";

// Phase 5 task 4: the governance policy the schema-change flow's review rules read (D36).

const client = createApiClient({ baseUrl: "http://api.test" });

describe("getGovernancePolicy", () => {
  it("asks for the effective policy with no environment, and returns it", async () => {
    let query = "";
    server.use(
      handle(
        op.getMigrationGovernancePolicyApiV1MigrationsConnectionIdGovernancePolicyGet,
        ({ request, params }) => {
          expect(params.connection_id).toBe(CONNECTION_ID);
          query = new URL(request.url).search;
          return {
            policy: null,
            effective_policy: governancePolicy,
            requested_scope: {
              scope_kind: "connection" as const,
              connection_id: CONNECTION_ID,
              workspace_id: workspaces.owner.id,
            },
          };
        }
      )
    );
    const read = await getGovernancePolicy(client, CONNECTION_ID);
    expect(read.effective_policy?.review_required_risk_levels).toEqual([
      "destructive",
      "security_sensitive",
    ]);
    expect(query).toBe("?include_effective=true");
  });

  it("needs the connection id at compile time", () => {
    // @ts-expect-error the path id is required.
    const call = () => getGovernancePolicy(client);
    expect(typeof call).toBe("function");
  });
});
