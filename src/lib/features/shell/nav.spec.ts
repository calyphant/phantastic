import { existsSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { AccessContext } from "#lib/domain/access/can.ts";
import { NAV, navFor, type NavLevel } from "./nav.ts";
import { pageExists, pathOf, routeIdOf, type RouteId } from "./routes.ts";
import { pageTitle } from "./title.ts";

const WS = "0f3c1c7e-5a21-4c0e-9d49-2b1a6f9d8e10";
const CONN = "3a9e1f20-6b7c-4d8e-9f01-a2b3c4d5e6f7";
const params = { workspaceId: WS, connectionId: CONN };

const ALL: ReadonlySet<RouteId> = new Set(
  Object.values(NAV).flatMap((groups) =>
    groups.flatMap((g) => g.entries.map((e) => e.page ?? e.route))
  )
);

const owner: AccessContext = { role: "owner" };
const viewer: AccessContext = { role: "viewer" };
const guest: AccessContext = { role: null, guest: true };

const ids = (level: NavLevel, access: AccessContext | null, pages = ALL) =>
  navFor(level, { params, access, current: null }, pages).flatMap((s) => s.items.map((i) => i.id));

describe("routes", () => {
  it("turns page files into route ids", () => {
    expect(routeIdOf("/src/routes/+page.svelte")).toBe("/");
    expect(routeIdOf("/src/routes/(account)/workspaces/+page.svelte")).toBe(
      "/(account)/workspaces"
    );
    expect(routeIdOf("/src/routes/w/[workspaceId]/+page.svelte")).toBe("/w/[workspaceId]");
  });

  it("builds a path with groups removed and parameters filled, and refuses a hole", () => {
    expect(pathOf("/(account)/workspaces", {})).toBe("/workspaces");
    expect(pathOf("/w/[workspaceId]/c/[connectionId]/tables", params)).toBe(
      `/w/${WS}/c/${CONN}/tables`
    );
    expect(() => pathOf("/w/[workspaceId]", {})).toThrow(/workspaceId/);
    // A matched parameter is named before its matcher.
    expect(
      pathOf("/w/[workspaceId]/c/[connectionId]/tables/[schema]/[table]/export/[format=format]", {
        ...params,
        schema: "public",
        table: "users",
        format: "csv",
      })
    ).toBe(`/w/${WS}/c/${CONN}/tables/public/users/export/csv`);
  });

  it("knows exactly the pages on disk, for every route the navigation names", () => {
    for (const route of ALL) {
      expect(pageExists(route), route).toBe(existsSync(`src/routes${route}/+page.svelte`));
    }
    expect(pageExists("/(site)")).toBe(true);
  });
});

describe("NAV", () => {
  it("names each route once per level and fills only the parameters it is given", () => {
    for (const [level, groups] of Object.entries(NAV)) {
      const routes = groups.flatMap((g) => g.entries.map((e) => e.route));
      expect(new Set(routes).size, level).toBe(routes.length);
      for (const route of routes) expect(() => pathOf(route, params)).not.toThrow();
    }
  });

  it("shows the connection's Schema once the list exists, though /schema only redirects (Phase 5 D1)", () => {
    expect(pageExists("/w/[workspaceId]/c/[connectionId]/schema/[schema]")).toBe(true);
    const schema = navFor("connection", {
      params,
      access: viewer,
      current: "/w/[workspaceId]/c/[connectionId]/schema/[schema]",
    })
      .flatMap((s) => s.items)
      .find((item) => item.id === "schema");
    expect(schema?.href).toBe(`/w/${WS}/c/${CONN}/schema`);
    expect(schema?.current).toBe(true);
  });

  it("shows the connection's Tables, which resolves to the page on disk (Phase 4 task 20)", () => {
    expect(pageExists("/w/[workspaceId]/c/[connectionId]/tables")).toBe(true);
    const tables = navFor("connection", { params, access: viewer, current: null })
      .flatMap((s) => s.items)
      .find((item) => item.id === "tables");
    expect(tables?.href).toBe(`/w/${WS}/c/${CONN}/tables`);
    // A guest reads rows too (`rows.read`).
    expect(ids("connection", guest)).toContain("tables");
    // A table's grid keeps Tables current, for the breadcrumb and the title.
    const onGrid = navFor("connection", {
      params,
      access: viewer,
      current: "/w/[workspaceId]/c/[connectionId]/tables/[schema]/[table]",
    })
      .flatMap((s) => s.items)
      .find((item) => item.current);
    expect(onGrid?.id).toBe("tables");
  });

  it("shows nothing whose page does not exist", () => {
    for (const level of Object.keys(NAV) as NavLevel[]) {
      expect(ids(level, owner, new Set())).toEqual([]);
    }
  });

  it("asks can() in a workspace: a viewer loses admin reads, a guest loses member pages", () => {
    expect(ids("workspace", owner)).toEqual([
      "home",
      "connections",
      "members",
      "share-links",
      "audit",
      "settings",
    ]);
    expect(ids("workspace", viewer)).toEqual(["home", "connections", "members", "settings"]);
    expect(ids("workspace", guest)).toEqual(["home", "connections"]);
    expect(ids("connection", guest)).toEqual([
      "overview",
      "tables",
      "schema",
      "extensions",
      "query",
      "migrations",
    ]);
  });

  it("shows Environments to a viewer, since a viewer reads it (task 64, D28)", () => {
    expect(ids("workspace_settings", owner)).toContain("environments");
    expect(ids("workspace_settings", viewer)).toContain("environments");
  });

  it("never shows an entry with an action when there is no one to ask about", () => {
    expect(ids("workspace", null)).toEqual([]);
  });

  it("keeps the admin groups in F1 order and drops an empty group", () => {
    const sections = navFor(
      "admin",
      { params, access: null, current: null },
      new Set(["/admin/audit"])
    );
    expect(sections.map((s) => s.id)).toEqual(["audit"]);
    expect(navFor("admin", { params, access: null, current: null }, ALL).map((s) => s.id)).toEqual([
      "main",
      "people",
      "tenants",
      "support",
      "billing",
      "platform",
      "audit",
    ]);
  });

  it("marks the entry for the page on screen", () => {
    const [section] = navFor(
      "connection",
      { params, access: owner, current: "/w/[workspaceId]/c/[connectionId]/tables" },
      ALL
    );
    expect(section.items.find((i) => i.current)?.id).toBe("tables");
  });
});

describe("pageTitle", () => {
  it("puts the most specific part first and skips empty parts", () => {
    expect(pageTitle("Columns", "users")).toBe("Columns · users · Calyphant");
    expect(pageTitle(null, "", "Members")).toBe("Members · Calyphant");
    expect(pageTitle()).toBe("Calyphant");
  });
});

describe("Phase 1 account pages (task 50)", () => {
  // The route tree as built: no injected page set, so this fails if a Phase 1 page goes missing.
  const shown = navFor("account", { params: {}, access: null, current: null }).flatMap((s) =>
    s.items.map((i) => i.id)
  );

  it("shows every Phase 1 entry of the account sidebar", () => {
    for (const id of [
      "workspaces",
      "notifications",
      "profile",
      "security",
      "preferences",
      "api-keys",
    ]) {
      expect(shown, id).toContain(id);
    }
  });

  it("keeps billing hidden until its page exists", () => {
    expect(pageExists("/(account)/account/billing")).toBe(false);
    expect(shown).not.toContain("billing");
  });
});

describe("Phase 3 connection pages (task 38)", () => {
  // The route tree as built, so this fails if a Phase 3 page goes missing or one lands early.
  const shown = (level: NavLevel, access: AccessContext) =>
    navFor(level, { params, access, current: null }).flatMap((s) => s.items.map((i) => i.id));

  it("shows the workspace's Connections entry", () => {
    expect(shown("workspace", owner)).toContain("connections");
    expect(shown("workspace", guest)).toContain("connections");
  });

  it("shows the connection's Overview and Settings, Settings only to members", () => {
    expect(shown("connection", owner)).toEqual(expect.arrayContaining(["overview", "settings"]));
    expect(shown("connection", guest)).toContain("overview");
    expect(shown("connection", guest)).not.toContain("settings");
  });

  it("keeps the later phases' connection pages hidden until theirs exist", () => {
    for (const id of ["backups", "monitoring"]) {
      expect(shown("connection", owner), id).not.toContain(id);
    }
    // Phase 4 built Tables, Phase 5 the Schema list, Phase 6 the Timeline and Phase 7 Query.
    expect(shown("connection", owner)).toContain("tables");
    expect(shown("connection", owner)).toContain("schema");
    expect(shown("connection", owner)).toContain("query");
    expect(shown("connection", owner)).toContain("migrations");
  });

  it("keeps Connections current on the new-connection form", () => {
    const items = navFor("workspace", {
      params,
      access: owner,
      current: "/w/[workspaceId]/connections/new",
    }).flatMap((s) => s.items);
    expect(items.find((i) => i.current)?.id).toBe("connections");
  });
});
