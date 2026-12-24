import { http, HttpResponse, type HttpHandler } from "msw";
import type {
  ConnectionErrorResponse,
  ConnectionResponse,
  CreateConnectionRequest,
  SslAdvisory,
  SslMode,
  TestConnectionResponse,
  UpdateConnectionRequest,
  WorkspaceRole,
} from "#lib/api/index.ts";
import { ROLE_RANK } from "#lib/domain/access/actions.ts";
import { handle, op, problem, type ResolverInfo } from "#lib/testing/api/handlers.ts";
import { readWriteConnection } from "#lib/testing/api/fixtures/connections.ts";
import { dataOf, state } from "./state.ts";

// Phase 3 (task 9): every connection route over `state.connections`, answering with the codes
// of `ConnectionErrorResponse` as connections.md documents them. The URL's host picks the
// database's behaviour, so a test chooses an outcome by the URL it types:
//
//   private-ca  verify-full fails until a CA PEM is sent (`SSL_VERIFY_FULL_FAILED`)
//   down        the database does not answer (`success: false`)
//   blocked     the host resolves to a private address (`BLOCKED_HOST`)
//   nowhere     the host name does not resolve (`UNRESOLVABLE_HOST`)
//   sleepy      the database was asleep (`was_sleeping`)
//   reader      the role can only read
//   broken      the baseline fails and stays failed on Retry
//
// A PEM is valid when it holds `BEGIN CERTIFICATE`, and refused at handshake when it also holds
// `REJECT`. Dates are made from the mock's clock, so they never age out of a test.

interface Helpers {
  claimsOf(request: { headers: Headers }): { sub?: string; workspace_id?: string | null } | null;
  unauthorized(): Response;
}

type Caller =
  | { kind: "member"; workspaceId: string; role: WorkspaceRole; sub: string }
  | { kind: "guest"; workspaceId: string };

type Code = ConnectionErrorResponse["code"];
const MODES: readonly SslMode[] = [
  "disable",
  "allow",
  "prefer",
  "require",
  "verify-ca",
  "verify-full",
];
const PEM_MAX = 32 * 1024;

const json = (status: number, body: unknown) => HttpResponse.json(body as never, { status });

/** A `ConnectionErrorResponse`: `code` repeated in `detail`, with any extra fields beside it. */
const coded = (status: number, code: Code, message: string, extra: object = {}) =>
  json(status, { code, error: message, detail: { code, message, ...extra }, request_id: "mock" });

const notFound = () => coded(404, "CONNECTION_NOT_FOUND", "Connection not found");

/** The parts of a database URL the mock reads. Never echoed: it holds the password. */
function parse(url: string) {
  const match = /^[a-z+]+:\/\/(?:([^:@/]*)(?::[^@/]*)?@)?([^:/?#]+)(?::(\d+))?\/?([^?#]*)/i.exec(
    url
  );
  const query = url.includes("?") ? url.slice(url.indexOf("?") + 1).split("#")[0]! : "";
  const sslmode =
    query
      .split("&")
      .find((p) => p.toLowerCase().startsWith("sslmode="))
      ?.slice(8) ?? null;
  return {
    user: match?.[1] ?? "",
    host: match?.[2] ?? "",
    port: Number(match?.[3] ?? 5432),
    database: match?.[4] || "postgres",
    sslmode,
  };
}

const validPem = (pem: string) => pem.includes("BEGIN CERTIFICATE");
const fingerprintOf = (pem: string) =>
  `sha256:${Buffer.from(pem).toString("hex").padEnd(64, "0").slice(0, 64).toUpperCase()}`;

function advisoryFor(mode: string | null): SslAdvisory | null {
  if (mode === "require") {
    return {
      code: "SSL_REQUIRE_NO_CA_VERIFY",
      severity: "warning",
      sslmode: "require",
      message:
        "This connection uses sslmode=require, which encrypts traffic but does not verify the server certificate chain or hostname.",
      recommended_action: "Change sslmode=require to sslmode=verify-full in the connection URL.",
    };
  }
  if (mode === "verify-ca") {
    return {
      code: "SSL_VERIFY_CA_NO_HOSTNAME_CHECK",
      severity: "info",
      sslmode: "verify-ca",
      message: "The CA chain is verified but the host name is not checked.",
      recommended_action: "Prefer sslmode=verify-full.",
    };
  }
  return null;
}

const providerOf = (host: string) =>
  host.endsWith("neon.tech") ? "neon" : host.includes("supabase") ? "supabase" : "unknown";

/**
 * The fixed reason the server gives when the test before a change finds the host blocked or
 * unresolvable, or `null` (connections.md, Error Codes, 2026-12-07). `ssl-mode` and `ca-bundle`
 * carry it in their refusal's message; neither repeats the test's `error_code`.
 */
function hostRefusal(host: string | null | undefined): string | null {
  if (host?.includes("nowhere")) return "The host name could not be resolved.";
  if (host?.includes("blocked")) return "The host resolves to a private or internal address.";
  return null;
}

/** What a test of this URL finds, as `POST /test` answers it. */
function probe(url: string, pem: string | null): TestConnectionResponse {
  const { user, host, port, database, sslmode } = parse(url);
  const effective = (sslmode ?? "verify-full") as SslMode;
  const base = {
    host,
    port,
    database,
    cloud_provider: providerOf(host),
    effective_sslmode: effective,
  };
  if (host.includes("nowhere")) {
    return {
      ...base,
      success: false,
      error: "The host name did not resolve.",
      error_code: "UNRESOLVABLE_HOST",
    } as TestConnectionResponse;
  }
  if (host.includes("blocked")) {
    return {
      ...base,
      success: false,
      error: "The host resolves to an address Calyphant does not connect to.",
      error_code: "BLOCKED_HOST",
    } as TestConnectionResponse;
  }
  if (host.includes("down")) {
    return {
      ...base,
      success: false,
      error: "Connection refused. Check the host and port.",
    } as TestConnectionResponse;
  }
  if (host.includes("private-ca") && effective === "verify-full" && !pem) {
    return {
      ...base,
      success: false,
      error: "TLS verification failed: certificate verify failed: self-signed certificate",
      error_code: "SSL_VERIFY_FULL_FAILED",
      available_fallbacks: ["verify-ca", "require"],
      ca_bundle_upload_supported: true,
    } as TestConnectionResponse;
  }
  const reader = user.includes("reader");
  return {
    ...base,
    success: true,
    pg_version: "PostgreSQL 17.2",
    pg_version_num: 170002,
    was_sleeping: host.includes("sleepy"),
    error: null,
    capabilities: {
      ...readWriteConnection.capabilities,
      extensions: [{ name: "plpgsql", default_version: "1.0", installed_version: "1.0" }],
      privileges: {
        can_create_schema: !reader,
        can_manage_extensions: !reader,
        can_read_stats: true,
        current_role: reader ? "app_reader" : "app_owner",
        is_read_only: reader,
        missing_roles: reader ? ["pg_write_all_data"] : [],
        privilege_warnings: reader ? ["The role cannot write to any table."] : [],
      },
      ssl_advisory: advisoryFor(effective),
    },
  } as TestConnectionResponse;
}

const slugOf = (name: string) =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

let serial = 0;
const newId = () => {
  serial += 1;
  return `77777777-7777-4777-8777-${String(Date.now() % 1e8).padStart(8, "0")}${String(serial % 10000).padStart(4, "0")}`;
};

export function connectionHandlers(h: Helpers): HttpHandler[] {
  function caller(info: ResolverInfo): Caller | Response {
    const claims = h.claimsOf(info.request);
    const workspaceId = claims?.workspace_id;
    if (!claims?.sub || !workspaceId) return h.unauthorized();
    if (claims.sub.startsWith("guest:")) return { kind: "guest", workspaceId };
    const role = dataOf(workspaceId).members.find((m) => m.user_id === claims.sub)?.role;
    if (!role) return h.unauthorized();
    return { kind: "member", workspaceId, role, sub: claims.sub };
  }

  const guestRefused = () =>
    problem(403, {
      code: "SHARE_GUEST_FORBIDDEN",
      error: "Share-link guests have viewer-only workspace access.",
    });

  const refuse = (current: WorkspaceRole, required: WorkspaceRole) =>
    json(403, {
      code: "INSUFFICIENT_ROLE",
      error: `Requires ${required} role.`,
      detail: {
        code: "INSUFFICIENT_ROLE",
        message: `Requires ${required} role.`,
        current_role: current,
        required_role: required,
        allowed_roles: (Object.keys(ROLE_RANK) as WorkspaceRole[]).filter(
          (r) => ROLE_RANK[r] >= ROLE_RANK[required]
        ),
      },
    });

  /** A member at `min` or above (or a guest where the route allows one). */
  function need(info: ResolverInfo, min: WorkspaceRole, guest = false) {
    const who = caller(info);
    if (who instanceof Response) return who;
    if (who.kind === "guest") return guest ? who : guestRefused();
    if (ROLE_RANK[who.role] < ROLE_RANK[min]) return refuse(who.role, min);
    return who;
  }

  /** The connection the path names, in the caller's workspace, or the coded 404. */
  function target(info: ResolverInfo, min: WorkspaceRole, guest = false) {
    const who = need(info, min, guest);
    if (who instanceof Response) return who;
    const found = state.connections.find(
      (c) => c.id === info.params.connection_id && c.workspace_id === who.workspaceId
    );
    return found ? { who, connection: found } : notFound();
  }

  const replace = (next: ConnectionResponse) => {
    state.connections = state.connections.map((c) => (c.id === next.id ? next : c));
    return next;
  };

  const ready = (c: ConnectionResponse): ConnectionResponse => ({
    ...c,
    status: "active",
    lifecycle_state: "ready",
    baseline_state: {
      is_ready: true,
      lifecycle_state: "ready",
      last_attempt_status: "valid_snapshot",
      last_error: null,
      last_error_code: null,
      retry_available: false,
      migration_id: "88888888-0000-4000-8000-000000000001",
      migration_version: "v1",
    },
  });

  const failedBaseline = (c: ConnectionResponse): ConnectionResponse => ({
    ...c,
    status: "degraded",
    lifecycle_state: "baseline_required",
    baseline_state: {
      is_ready: false,
      lifecycle_state: "baseline_required",
      last_attempt_status: "failed",
      last_error: "Schema introspection timed out after 20 seconds.",
      last_error_code: "INTROSPECTION_TIMEOUT",
      retry_available: true,
    },
  });

  const body = async <T>(info: ResolverInfo) => (await info.request.json()) as T;

  /** The CA PEM checks `/test`, create and upload share (D2). */
  function pemProblem(pem: string): Response | null {
    if (new TextEncoder().encode(pem).length > PEM_MAX) {
      return coded(413, "CA_BUNDLE_TOO_LARGE", "CA bundle exceeds 32768 bytes.");
    }
    if (!validPem(pem)) return coded(422, "CA_BUNDLE_INVALID_PEM", "Not a PEM certificate.");
    if (pem.includes("REJECT")) {
      return coded(
        422,
        "CA_BUNDLE_REJECTED",
        "TLS handshake failed: unknown certificate authority"
      );
    }
    return null;
  }

  return [
    handle(op.testConnectionApiV1ConnectionsTestPost, async (info) => {
      const who = need(info, "viewer");
      if (who instanceof Response) return who;
      const req = await body<{ url: string; ca_bundle_pem?: string | null }>(info);
      const pem = req.ca_bundle_pem ?? null;
      if (pem !== null) {
        if (who.kind === "member" && who.role !== "owner") return refuse(who.role, "owner");
        const mode = parse(req.url).sslmode;
        if (mode !== "verify-ca" && mode !== "verify-full") {
          return coded(
            422,
            "CA_BUNDLE_REQUIRES_VERIFYING_SSLMODE",
            "A CA bundle needs verify-ca or verify-full."
          );
        }
        const bad = pemProblem(pem);
        if (bad) return bad;
      }
      return probe(req.url, pem);
    }),

    handle(op.createConnectionApiV1ConnectionsPost, async (info) => {
      const who = need(info, "viewer");
      if (who instanceof Response) return who;
      if (who.kind !== "member") return guestRefused();
      const req = await body<CreateConnectionRequest>(info);
      const pem = req.ca_bundle_pem ?? null;
      const parsed = parse(req.url);
      const policy = dataOf(who.workspaceId).policy;
      if (pem !== null && who.role !== "owner") return refuse(who.role, "owner");
      if (pem !== null && new TextEncoder().encode(pem).length > PEM_MAX) {
        return coded(413, "CA_BUNDLE_TOO_LARGE", "CA bundle exceeds 32768 bytes.");
      }
      if (req.keep_alive_enabled && !state.canKeepAlive) {
        return problem(403, {
          code: "ENTITLEMENT_EXCEEDED",
          error: "Keep-alive is not available on this plan.",
        });
      }
      const ack = req.acknowledged_sslmode ?? null;
      if (ack !== null && (!MODES.includes(ack as SslMode) || (parsed.sslmode ?? ack) !== ack)) {
        return coded(
          422,
          "SSL_MODE_INVALID_ACKNOWLEDGMENT",
          "acknowledged_sslmode does not match."
        );
      }
      if (parsed.sslmode === null && ack === null) {
        return coded(422, "SSL_MODE_UNSPECIFIED", "Your connection URL has no sslmode set.", {
          recommended_sslmode: "verify-full",
        });
      }
      const mode = parsed.sslmode ?? ack;
      if (pem !== null && mode !== "verify-ca" && mode !== "verify-full") {
        return coded(
          422,
          "CA_BUNDLE_REQUIRES_VERIFYING_SSLMODE",
          "A CA bundle needs verify-ca or verify-full."
        );
      }
      if (policy.require_verify_full_on_connections && mode !== "verify-full") {
        return coded(
          422,
          "WORKSPACE_POLICY_TLS_VERIFY_FULL_REQUIRED",
          "This workspace requires sslmode=verify-full on every connection."
        );
      }
      if (policy.require_ca_bundle_pinned && mode === "verify-full" && pem === null) {
        return coded(
          422,
          "WORKSPACE_POLICY_CA_BUNDLE_PINNING_REQUIRED",
          "This workspace requires a pinned CA bundle on verify-full connections."
        );
      }
      if (pem !== null) {
        const bad = pemProblem(pem);
        if (bad) return bad;
      }
      const result = probe(req.url, pem);
      if (!result.success) {
        return coded(422, "CONNECTION_TEST_FAILED", `Connection test failed: ${result.error}`);
      }
      const name = req.name.trim();
      const mine = state.connections.filter((c) => c.workspace_id === who.workspaceId);
      if (
        mine.some(
          (c) =>
            c.name.toLowerCase() === name.toLowerCase() ||
            (c.host === parsed.host && c.port === parsed.port && c.database === parsed.database)
        )
      ) {
        return coded(
          409,
          "CONNECTION_CONFLICT",
          "A connection with the same name or database endpoint already exists in this workspace."
        );
      }
      const created: ConnectionResponse = {
        ...readWriteConnection,
        id: newId(),
        workspace_id: who.workspaceId,
        name,
        slug: slugOf(name),
        host: parsed.host,
        port: parsed.port,
        database: parsed.database,
        default_schema: req.default_schema ?? "public",
        cloud_provider: result.cloud_provider ?? "unknown",
        pg_version: result.pg_version ?? null,
        status: "active",
        ssl_mode: (mode as SslMode) ?? null,
        ca_bundle_fingerprint: pem ? fingerprintOf(pem) : null,
        keep_alive_enabled: req.keep_alive_enabled ?? false,
        keep_alive_interval_seconds: req.keep_alive_interval_seconds ?? 300,
        last_connected_at: new Date().toISOString(),
        created_at: new Date().toISOString(),
        capabilities: result.capabilities!,
        lifecycle_state: "baseline_required",
        baseline_state: {
          is_ready: false,
          lifecycle_state: "baseline_required",
          last_attempt_status: null,
          retry_available: false,
        },
      };
      const saved = parsed.host.includes("broken") ? failedBaseline(created) : created;
      state.connections.push(saved);
      // The first-run checklist's connection step is done once a connection is saved.
      const steps = state.onboarding.get(who.sub);
      if (steps) steps.connection = true;
      return json(201, saved);
    }),

    handle(op.getConnectionApiV1ConnectionsConnectionIdGet, (info) => {
      const found = target(info, "viewer", true);
      return found instanceof Response ? found : found.connection;
    }),

    handle(op.updateConnectionApiV1ConnectionsConnectionIdPatch, async (info) => {
      const found = target(info, "editor");
      if (found instanceof Response) return found;
      const req = await body<UpdateConnectionRequest>(info);
      const { connection, who } = found;
      if (req.keep_alive_enabled && !state.canKeepAlive) {
        return problem(403, {
          code: "ENTITLEMENT_EXCEEDED",
          error: "Keep-alive is not available on this plan.",
        });
      }
      const name = req.name?.trim();
      if (
        name &&
        state.connections.some(
          (c) =>
            c.workspace_id === who.workspaceId &&
            c.id !== connection.id &&
            c.name.toLowerCase() === name.toLowerCase()
        )
      ) {
        return coded(409, "CONNECTION_CONFLICT", "A connection with the same name already exists.");
      }
      if (req.default_schema === "missing") {
        return coded(422, "CONNECTION_UPDATE_INVALID", 'Schema "missing" does not exist.');
      }
      return replace({
        ...connection,
        ...(name ? { name, slug: slugOf(name) } : {}),
        ...(req.default_schema ? { default_schema: req.default_schema } : {}),
        ...(req.keep_alive_enabled != null ? { keep_alive_enabled: req.keep_alive_enabled } : {}),
        ...(req.keep_alive_interval_seconds != null
          ? { keep_alive_interval_seconds: req.keep_alive_interval_seconds }
          : {}),
      });
    }),

    handle(op.deleteConnectionApiV1ConnectionsConnectionIdDelete, (info) => {
      const found = target(info, "admin");
      if (found instanceof Response) return found;
      state.connections = state.connections.filter((c) => c.id !== found.connection.id);
      return new HttpResponse(null, { status: 204 }) as never;
    }),

    handle(op.pingConnectionApiV1ConnectionsConnectionIdPingPost, (info) => {
      const found = target(info, "viewer");
      if (found instanceof Response) return found;
      const { connection } = found;
      if (connection.host?.includes("down")) {
        replace({ ...connection, status: "unreachable", connectivity_error: "Ping failed." });
        return { success: false, message: "Database did not respond within 15 seconds." };
      }
      replace({
        ...connection,
        status: "active",
        connectivity_error: null,
        last_connected_at: new Date().toISOString(),
      });
      return { success: true, message: "Database is alive." };
    }),

    handle(op.connectionPresenceHeartbeatApiV1ConnectionsConnectionIdHeartbeatPost, (info) => {
      const found = target(info, "viewer", true);
      if (found instanceof Response) return found;
      const id = found.connection.id;
      state.heartbeats.set(id, (state.heartbeats.get(id) ?? 0) + 1);
      return json(202, { status: "acknowledged" });
    }),

    handle(op.refreshConnectionApiV1ConnectionsConnectionIdRefreshPost, (info) => {
      const found = target(info, "viewer");
      if (found instanceof Response) return found;
      const { connection } = found;
      // A host that is down, blocked or unresolvable: still a `200`, with the status saying so.
      // The reason lands in `connectivity_error` (connections.md, 2026-12-08); success clears it.
      const refused = hostRefusal(connection.host);
      if (connection.host?.includes("down") || refused)
        return replace({
          ...connection,
          status: "unreachable",
          connectivity_error: refused ?? "Database did not respond within 15 seconds.",
        });
      return replace({
        ...connection,
        status: connection.status === "degraded" ? "degraded" : "active",
        connectivity_error: null,
        pg_version: "17.3",
        last_connected_at: new Date().toISOString(),
      });
    }),

    handle(op.switchConnectionSslModeApiV1ConnectionsConnectionIdSslModePost, async (info) => {
      const found = target(info, "editor");
      if (found instanceof Response) return found;
      const { connection, who } = found;
      const { sslmode } = await body<{ sslmode: SslMode }>(info);
      const refused = hostRefusal(connection.host);
      if (refused) return coded(422, "SSL_MODE_SWITCH_REFUSED", refused);
      const policy = dataOf(who.workspaceId).policy;
      if (policy.require_verify_full_on_connections && sslmode !== "verify-full") {
        return coded(
          422,
          "WORKSPACE_POLICY_TLS_VERIFY_FULL_REQUIRED",
          "This workspace requires sslmode=verify-full on every connection."
        );
      }
      if (
        policy.require_ca_bundle_pinned &&
        sslmode === "verify-full" &&
        !connection.ca_bundle_fingerprint
      ) {
        return coded(
          422,
          "WORKSPACE_POLICY_CA_BUNDLE_PINNING_REQUIRED",
          "This workspace requires a pinned CA bundle on verify-full connections."
        );
      }
      if (
        connection.host?.includes("private-ca") &&
        sslmode === "verify-full" &&
        !connection.ca_bundle_fingerprint
      ) {
        return coded(
          422,
          "SSL_MODE_SWITCH_REFUSED",
          "TLS verification failed: certificate verify failed: self-signed certificate"
        );
      }
      return replace({
        ...connection,
        ssl_mode: sslmode,
        capabilities: { ...connection.capabilities, ssl_advisory: advisoryFor(sslmode) },
      });
    }),

    handle(op.retryConnectionBaselineApiV1ConnectionsConnectionIdBaselineRetryPost, (info) => {
      const found = target(info, "admin");
      if (found instanceof Response) return found;
      const { connection } = found;
      if (connection.lifecycle_state === "ready") return connection;
      return replace(
        connection.host?.includes("broken") ? failedBaseline(connection) : ready(connection)
      );
    }),

    handle(
      op.reonboardConnectionBaselineApiV1ConnectionsConnectionIdBaselineReonboardPost,
      async (info) => {
        const found = target(info, "admin");
        if (found instanceof Response) return found;
        const { connection } = found;
        const { reason } = await body<{ reason: string }>(info);
        if (!reason.trim()) {
          return coded(422, "CONNECTION_UPDATE_INVALID", "reason must not be blank.");
        }
        if (connection.host?.includes("broken")) {
          // Validation failed: the lineage stays, the failure is recorded, and the answer is the
          // declared 409, whose body is the connection (D9).
          const kept = replace({
            ...connection,
            baseline_state: {
              ...connection.baseline_state,
              last_attempt_status: "failed",
              last_error: "Baseline introspection failed: the schema changed during the read.",
              last_error_code: "INTROSPECTION_INCONSISTENT",
            },
          });
          return json(409, kept);
        }
        // A fresh baseline replaces the lineage, and the connection is ready again.
        return replace(ready(connection));
      }
    ),

    handle(op.uploadConnectionCaBundleApiV1ConnectionsConnectionIdCaBundlePost, async (info) => {
      const found = target(info, "owner");
      if (found instanceof Response) return found;
      const { pem } = await body<{ pem: string }>(info);
      const bad = pemProblem(pem);
      if (bad) return bad;
      const refused = hostRefusal(found.connection.host);
      if (refused) return coded(422, "CA_BUNDLE_REJECTED", refused);
      const next = replace({ ...found.connection, ca_bundle_fingerprint: fingerprintOf(pem) });
      return { connection_id: next.id, ca_bundle_fingerprint: next.ca_bundle_fingerprint };
    }),

    handle(op.removeConnectionCaBundleApiV1ConnectionsConnectionIdCaBundleDelete, (info) => {
      const found = target(info, "owner");
      if (found instanceof Response) return found;
      const { connection, who } = found;
      const policy = dataOf(who.workspaceId).policy;
      if (policy.require_ca_bundle_pinned && connection.ssl_mode === "verify-full") {
        return coded(
          422,
          "WORKSPACE_POLICY_CA_BUNDLE_PINNING_REQUIRED",
          "This workspace requires a pinned CA bundle on verify-full connections."
        );
      }
      const next = replace({ ...connection, ca_bundle_fingerprint: null });
      return { connection_id: next.id, ca_bundle_fingerprint: null };
    }),

    // ── Test controls ────────────────────────────────────────────────────────────────────
    // The baseline finishing in the background, as the socket would report it.
    http.post("*/__mock/connections/:id/ready", ({ params }) => {
      const found = state.connections.find((c) => c.id === params.id);
      if (!found) return new HttpResponse(null, { status: 404 });
      replace(ready(found));
      return new HttpResponse(null, { status: 204 });
    }),

    // Set fields of a connection directly (status, ssl_mode, host…), for a state to start from.
    http.post("*/__mock/connections/:id/patch", async ({ request, params }) => {
      const found = state.connections.find((c) => c.id === params.id);
      if (!found) return new HttpResponse(null, { status: 404 });
      replace({ ...found, ...((await request.json()) as Partial<ConnectionResponse>) });
      return new HttpResponse(null, { status: 204 });
    }),

    // Many connections in one workspace, for paging past the first 100.
    http.post("*/__mock/connections/seed", async ({ request }) => {
      const { workspaceId, count } = (await request.json()) as {
        workspaceId: string;
        count: number;
      };
      for (let i = 0; i < count; i++) {
        const n = String(i + 1).padStart(3, "0");
        state.connections.unshift({
          ...readWriteConnection,
          id: `99999999-9999-4999-8999-${workspaceId.slice(-4)}0000${n.padStart(4, "0")}`,
          workspace_id: workspaceId,
          name: `db-${n}`,
          slug: `db-${n}`,
          host: `db-${n}.example.com`,
        });
      }
      return new HttpResponse(null, { status: 204 });
    }),

    // One connection made from the ready fixture with the given fields, in any workspace.
    http.post("*/__mock/connections/add", async ({ request }) => {
      const fields = (await request.json()) as Partial<ConnectionResponse> & {
        id: string;
        workspace_id: string;
      };
      state.connections.push({ ...structuredClone(readWriteConnection), ...fields });
      return new HttpResponse(null, { status: 204 });
    }),

    http.post("*/__mock/limits", async ({ request }) => {
      const { can_keep_alive } = (await request.json()) as { can_keep_alive: boolean };
      state.canKeepAlive = can_keep_alive;
      return new HttpResponse(null, { status: 204 });
    }),

    // Set the workspace security policy directly (D2's two policy refusals).
    http.post("*/__mock/policy", async ({ request }) => {
      const { workspaceId, ...policy } = (await request.json()) as {
        workspaceId: string;
        require_verify_full_on_connections?: boolean;
        require_ca_bundle_pinned?: boolean;
      };
      Object.assign(dataOf(workspaceId).policy, policy);
      return new HttpResponse(null, { status: 204 });
    }),

    // Reopen a person's first run at the given steps, for the /welcome connection leg.
    http.post("*/__mock/onboarding", async ({ request }) => {
      const { userId, name, connection } = (await request.json()) as {
        userId: string;
        name: boolean;
        connection: boolean;
      };
      const user = state.users.get(userId);
      if (!user) return new HttpResponse(null, { status: 404 });
      user.onboarding_completed_at = null;
      state.onboarding.set(userId, { name, connection });
      return new HttpResponse(null, { status: 204 });
    }),

    http.get("*/__mock/heartbeats/:id", ({ params }) =>
      HttpResponse.json({ count: state.heartbeats.get(String(params.id)) ?? 0 })
    ),
  ];
}
