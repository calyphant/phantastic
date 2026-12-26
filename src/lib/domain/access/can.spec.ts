import { describe, expect, it } from "vitest";
import {
  baselineRequiredConnection,
  readOnlyConnection,
  readWriteConnection,
  rowsOnlyConnection,
  unverifiedConnection,
} from "#lib/testing/api/fixtures/connections.ts";
import { workspaces } from "#lib/testing/api/fixtures/teams.ts";
import { ACTIONS, ROLE_RANK, rolesBelow, type Action, type ActionRule } from "./actions.ts";
import { can, connectionAccess, type AccessContext } from "./can.ts";

const writable = connectionAccess(readWriteConnection);
const readOnly = connectionAccess(readOnlyConnection);
const baseline = connectionAccess(baselineRequiredConnection);
const unverified = connectionAccess(unverifiedConnection);
const rowsOnly = connectionAccess(rowsOnlyConnection);

const actions = Object.entries(ACTIONS) as [Action, ActionRule][];
const roles = Object.keys(workspaces) as (keyof typeof workspaces)[];

/** The best case for the role: a writable, ready connection and no plan limit reached. */
const as = (role: AccessContext["role"], extra: Partial<AccessContext> = {}): AccessContext => ({
  role,
  connection: writable,
  ...extra,
});

const codeOf = (action: Action, ctx: AccessContext) => {
  const access = can(action, ctx);
  return access.allowed ? "allowed" : `${access.presentation}:${access.blocker.code}`;
};

describe("can, by role", () => {
  for (const role of roles) {
    it.each(actions)(`${role}: %s`, (action, rule) => {
      const expected =
        ROLE_RANK[workspaces[role].role] >= ROLE_RANK[rule.min]
          ? "allowed"
          : "hidden:role_required";
      expect(codeOf(action, as(workspaces[role].role))).toBe(expected);
    });
  }

  // Rows pinned to the area plans' Roles tables, so a wrong `min` in actions.ts fails here.
  it.each([
    ["members.invite", "editor", "hidden:role_required"],
    ["members.invite", "admin", "allowed"],
    ["workspace.delete", "admin", "hidden:role_required"],
    ["workspace.delete", "owner", "allowed"],
    ["schema.change", "viewer", "hidden:role_required"],
    ["schema.change", "editor", "allowed"],
    ["extensions.change", "viewer", "hidden:role_required"],
    ["extensions.change", "editor", "allowed"],
    ["rows.write", "viewer", "hidden:role_required"],
    ["rows.write", "editor", "allowed"],
    ["migration.apply", "editor", "allowed"],
    ["migration.revert", "editor", "hidden:role_required"],
    ["migration.revert", "admin", "allowed"],
    ["migration.manage", "editor", "hidden:role_required"],
    ["migration.manage", "admin", "allowed"],
    ["migration.promote", "editor", "hidden:role_required"],
    ["migration.activate", "viewer", "hidden:role_required"],
    ["migration.activate", "editor", "allowed"],
    ["migration.read", "viewer", "allowed"],
    ["migration.governance", "admin", "hidden:role_required"],
    ["connections.create", "viewer", "allowed"],
    ["connections.delete", "editor", "hidden:role_required"],
    ["connections.delete", "admin", "allowed"],
    ["connections.ping", "viewer", "allowed"],
    ["connections.refresh", "viewer", "allowed"],
    ["connections.edit", "viewer", "hidden:role_required"],
    ["connections.edit", "editor", "allowed"],
    ["connections.baseline", "editor", "hidden:role_required"],
    ["connections.baseline", "admin", "allowed"],
    ["connections.ca_bundle", "admin", "hidden:role_required"],
    ["connections.ca_bundle", "owner", "allowed"],
    ["restore.rewind", "editor", "hidden:role_required"],
    ["billing.manage", "editor", "hidden:role_required"],
    ["workspace.leave", "viewer", "allowed"],
    ["workspace.api_keys", "viewer", "allowed"],
    ["support_access.manage", "editor", "hidden:role_required"],
    ["support_access.manage", "admin", "allowed"],
    ["rows.export", "viewer", "allowed"],
    ["rows.copy", "viewer", "allowed"],
    ["tables.display_column", "editor", "hidden:role_required"],
    ["tables.display_column", "admin", "allowed"],
    ["tables.mask", "editor", "hidden:role_required"],
    ["tables.mask", "admin", "allowed"],
    ["tables.mask", "owner", "allowed"],
  ] as const)("%s as %s: %s", (action, role, expected) => {
    expect(codeOf(action, as(role))).toBe(expected);
  });

  it("names the role that is needed", () => {
    const access = can("members.invite", as("editor"));
    expect(access.allowed).toBe(false);
    if (!access.allowed) expect(access.blocker.label).toContain("Admin");
  });
});

describe("can, share-link guest", () => {
  it.each(actions)("%s", (action, rule) => {
    const ctx = as(null, { guest: true });
    expect(codeOf(action, ctx)).toBe(rule.guest ? "allowed" : "hidden:guest");
  });

  it("never lets a guest write, whatever role the context also carries", () => {
    for (const [action, rule] of actions) {
      if (rule.write) expect(can(action, as("owner", { guest: true })).allowed).toBe(false);
    }
  });
});

describe("can, impersonation", () => {
  it.each(actions)("%s", (action, rule) => {
    const ctx = as("owner", { impersonating: true });
    expect(codeOf(action, ctx)).toBe(rule.write ? "disabled:impersonation_read_only" : "allowed");
  });
});

describe("can, connection state", () => {
  // Phase 6 D3: revert writes to the database, manage does not.
  it("refuses migration.revert and allows migration.manage on a read-only connection", () => {
    expect(codeOf("migration.revert", as("owner", { connection: readOnly }))).toBe(
      "disabled:read_only_connection"
    );
    expect(codeOf("migration.manage", as("owner", { connection: readOnly }))).toBe("allowed");
  });

  it.each(actions)("read-only connection: %s", (action, rule) => {
    expect(codeOf(action, as("owner", { connection: readOnly }))).toBe(
      rule.writableConnection ? "disabled:read_only_connection" : "allowed"
    );
  });

  it.each(actions)("baseline_required: %s", (action, rule) => {
    expect(codeOf(action, as("owner", { connection: baseline }))).toBe(
      rule.baseline ? "disabled:baseline_required" : "allowed"
    );
  });

  it.each(actions)("no connection known: %s", (action, rule) => {
    expect(codeOf(action, as("owner", { connection: undefined }))).toBe(
      rule.writableConnection || rule.verifiedAccess || rule.baseline
        ? "disabled:connection_unknown"
        : "allowed"
    );
  });

  it.each(actions)("unverified write access: %s", (action, rule) => {
    expect(codeOf(action, as("owner", { connection: unverified }))).toBe(
      rule.writableConnection || rule.verifiedAccess ? "disabled:access_unverified" : "allowed"
    );
  });

  it.each(actions)("rows but no CREATE on the schema: %s", (action, rule) => {
    expect(codeOf(action, as("owner", { connection: rowsOnly }))).toBe(
      rule.ddl ? "disabled:read_only_connection" : "allowed"
    );
  });

  it("lets a schema change be previewed and saved for later on a read-only connection", () => {
    expect(codeOf("schema.change", as("editor", { connection: readOnly }))).toBe("allowed");
    expect(codeOf("schema.apply", as("editor", { connection: readOnly }))).toBe(
      "disabled:read_only_connection"
    );
  });

  it("lets an editor change RLS, policies and grants, and refuses a viewer and a guest (D12)", () => {
    expect(codeOf("schema.change", as("editor"))).toBe("allowed");
    expect(codeOf("schema.apply", as("editor"))).toBe("allowed");
    expect(codeOf("schema.change", as("viewer"))).toBe("hidden:role_required");
    expect(codeOf("schema.change", as(null, { guest: true }))).toBe("hidden:guest");
  });

  it("lets an editor preview an extension and save it for later, but not apply it, on a read-only or unverified connection (D12)", () => {
    for (const connection of [readOnly, unverified]) {
      expect(codeOf("extensions.change", as("editor", { connection }))).toBe("allowed");
      expect(codeOf("schema.apply", as("editor", { connection }))).toMatch(/^disabled:/);
    }
  });

  it("says why a read-only connection cannot write", () => {
    const access = can("rows.write", as("owner", { connection: readOnly }));
    expect(access.allowed ? null : access.blocker.message).toMatch(/standby/);
  });

  it("reads a connection stored before `access` from its privilege report, with DDL unverified", () => {
    const legacy = connectionAccess({
      ...readWriteConnection,
      capabilities: { ...readWriteConnection.capabilities, access: null },
    });
    expect(legacy).toMatchObject({ write: "yes", ddl: null });
    expect(codeOf("rows.write", as("owner", { connection: legacy }))).toBe("allowed");
    expect(codeOf("schema.apply", as("owner", { connection: legacy }))).toBe(
      "disabled:access_unverified"
    );
  });

  it("treats a connection with neither `access` nor a privilege report as unverified", () => {
    const unreported = connectionAccess({
      ...readWriteConnection,
      capabilities: { ...readWriteConnection.capabilities, access: null, privileges: null },
    });
    expect(unreported.write).toBe("unknown");
    expect(codeOf("rows.write", as("owner", { connection: unreported }))).toBe(
      "disabled:access_unverified"
    );
  });

  it("treats a connection the API sent without capabilities as unverified (task 94)", () => {
    // The schema says `capabilities` is always there; a response that breaks that still fails closed.
    const { capabilities: _dropped, ...rest } = readWriteConnection;
    void _dropped;
    const bare = connectionAccess(rest);
    expect(bare.write).toBe("unknown");
    expect(codeOf("rows.write", as("owner", { connection: bare }))).toBe(
      "disabled:access_unverified"
    );
  });

  it("fails closed on a context whose write state is unknown", () => {
    const ctx = as("owner", {
      connection: { write: undefined, reason: null, ddl: null, lifecycle: "ready" },
    });
    expect(codeOf("rows.write", ctx)).toBe("disabled:connection_unknown");
  });

  it("refuses a write state this build does not know, rather than reading it as writable", () => {
    const ctx = as("owner", {
      connection: {
        write: "partial" as unknown as "yes",
        reason: null,
        ddl: true,
        lifecycle: "ready",
      },
    });
    expect(codeOf("rows.write", ctx)).toBe("disabled:read_only_connection");
    expect(codeOf("schema.change", ctx)).toBe("allowed");
  });
});

describe("Phase 4 table actions (D20, D22)", () => {
  it("refuses a guest an export, though a guest may read rows", () => {
    expect(codeOf("rows.read", as(null, { guest: true }))).toBe("allowed");
    expect(codeOf("rows.export", as(null, { guest: true }))).toBe("hidden:guest");
    expect(codeOf("rows.copy", as(null, { guest: true }))).toBe("hidden:guest");
  });

  it("lets an admin set the display column and masking on a read-only connection", () => {
    for (const action of ["tables.display_column", "tables.mask"] as const) {
      expect(codeOf(action, as("admin", { connection: readOnly }))).toBe("allowed");
      expect(codeOf(action, as("admin", { connection: unverified }))).toBe("allowed");
    }
    expect(codeOf("rows.export", as("viewer", { connection: readOnly }))).toBe("allowed");
  });

  it("refuses both while impersonating, since they write to the connection", () => {
    expect(codeOf("tables.mask", as("owner", { impersonating: true }))).toBe(
      "disabled:impersonation_read_only"
    );
    expect(codeOf("rows.export", as("owner", { impersonating: true }))).toBe("allowed");
  });
});

describe("Phase 7 query and AI actions (D2, Q97)", () => {
  it("allows share-link guests to read queries and use AI assist, while refusing writes and registration", () => {
    expect(codeOf("query.run", as(null, { guest: true }))).toBe("allowed");
    expect(codeOf("ai.use", as(null, { guest: true }))).toBe("allowed");
    expect(codeOf("query.write", as(null, { guest: true }))).toBe("hidden:guest");
    expect(codeOf("queries.save", as(null, { guest: true }))).toBe("hidden:guest");
    expect(codeOf("ai.register", as(null, { guest: true }))).toBe("hidden:guest");
  });

  it("allows ai.register for editors on a read-only connection and denies viewers", () => {
    expect(codeOf("ai.register", as("editor", { connection: readOnly }))).toBe("allowed");
    expect(codeOf("ai.register", as("editor", { connection: unverified }))).toBe("allowed");
    expect(codeOf("ai.register", as("viewer"))).toBe("hidden:role_required");
    expect(codeOf("queries.save", as("viewer"))).toBe("allowed");
  });
});

describe("can, plan limits", () => {
  it.each(actions)("limit reached: %s", (action, rule) => {
    const reached = new Set(rule.limit ? [rule.limit] : []);
    expect(codeOf(action, as("owner", { limitsReached: reached }))).toBe(
      rule.limit ? "disabled:plan_limit" : "allowed"
    );
  });

  it("ignores a limit the action does not consume", () => {
    expect(codeOf("rows.write", as("owner", { limitsReached: new Set(["connections"]) }))).toBe(
      "allowed"
    );
  });
});

describe("can, unknown role", () => {
  for (const role of [undefined, null, "billing", "", "constructor", "__proto__"]) {
    it.each(actions)(`${JSON.stringify(role)}: %s`, (action, rule) => {
      // An account action has no workspace role to know, so an unknown one does not matter.
      const open = rule.account === true || (!rule.write && rule.min === "viewer");
      expect(codeOf(action, as(role))).toBe(open ? "allowed" : "disabled:role_unknown");
    });
  }
});

describe("can, precedence", () => {
  it("reports the role before the connection, so a viewer is not told to fix the connection", () => {
    expect(codeOf("rows.write", as("viewer", { connection: readOnly }))).toBe(
      "hidden:role_required"
    );
  });

  it("reports impersonation before the role", () => {
    expect(codeOf("workspace.delete", as("viewer", { impersonating: true }))).toBe(
      "disabled:impersonation_read_only"
    );
  });
});

describe("can, account actions (task 6, D7)", () => {
  const ACCOUNT_ACTIONS = [
    "account.profile",
    "account.security",
    "account.preferences",
    "account.api_keys",
    "account.delete",
    "notifications.write",
  ] as const satisfies readonly Action[];

  it.each(ACCOUNT_ACTIONS)("%s: allowed for an account session with no workspace role", (a) => {
    expect(codeOf(a, { role: null })).toBe("allowed");
  });

  it.each(ACCOUNT_ACTIONS)("%s: hidden for a guest", (a) => {
    expect(codeOf(a, { role: null, guest: true })).toBe("hidden:guest");
  });

  it.each(ACCOUNT_ACTIONS)("%s: disabled while impersonating", (a) => {
    expect(codeOf(a, { role: null, impersonating: true })).toBe("disabled:impersonation_read_only");
  });
});

describe("Phase 2 workspace actions (D4)", () => {
  const PHASE_2 = ["workspace.leave", "workspace.api_keys", "support_access.manage"] as const;

  it.each(PHASE_2)("%s: hidden for a guest", (action) => {
    expect(codeOf(action, as(null, { guest: true }))).toBe("hidden:guest");
  });

  it.each(PHASE_2)("%s: disabled while impersonating", (action) => {
    expect(codeOf(action, as("owner", { impersonating: true }))).toBe(
      "disabled:impersonation_read_only"
    );
  });
});

describe("rolesBelow", () => {
  it.each([
    ["owner", ["admin", "editor", "viewer"]],
    ["admin", ["editor", "viewer"]],
    ["editor", ["viewer"]],
    ["viewer", []],
  ] as const)("%s may hand out %j", (role, expected) => {
    expect(rolesBelow(role)).toEqual(expected);
  });

  it.each([null, undefined, "", "superuser", "constructor"])(
    "gives nothing for an unknown role %j (fails closed)",
    (role) => {
      expect(rolesBelow(role)).toEqual([]);
    }
  );

  it("never includes the actor's own role or a higher one", () => {
    for (const role of Object.keys(ROLE_RANK) as (keyof typeof ROLE_RANK)[]) {
      for (const below of rolesBelow(role)) expect(ROLE_RANK[below]).toBeLessThan(ROLE_RANK[role]);
    }
  });
});
