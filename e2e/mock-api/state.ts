import type {
  ApiKeyItem,
  ConnectionResponse,
  PendingInviteItem,
  ShareLinkResponse,
  SupportGrant,
  WorkspaceMemberItem,
  NotificationResponse,
  PreferencesResponse,
  UserResponse,
  WorkspaceSummary,
} from "#lib/api/index.ts";
import {
  baselineRequiredConnection,
  readOnlyConnection,
  readWriteConnection,
} from "#lib/testing/api/fixtures/connections.ts";
import {
  apiKeys,
  defaultPreferences,
  notificationRows,
} from "#lib/testing/api/fixtures/account.ts";
import {
  grantsFor,
  invitedWorkspace,
  invitesFor,
  rosterFor,
  shareLinksFor,
  workspaces,
} from "#lib/testing/api/fixtures/teams.ts";
import {
  onboardingIncomplete,
  signedInUser,
  slotless,
  superadmin,
} from "#lib/testing/api/fixtures/users.ts";

/** Every e2e user may sign in with this password unless a test changed theirs. */
export const PASSWORD = "correct horse battery staple";

/** One workspace's own data, made from the fixtures the first time a test touches it. */
export interface WorkspaceData {
  members: WorkspaceMemberItem[];
  /** Invites with the accept token the list never returns (teams.md). */
  invites: (PendingInviteItem & { token: string })[];
  shareLinks: ShareLinkResponse[];
  grants: SupportGrant[];
  policy: { require_verify_full_on_connections: boolean; require_ca_bundle_pinned: boolean };
  caFingerprint: string | null;
  defaultSchema: string | null;
  subdomain: string | null;
}

interface Onboarding {
  name: boolean;
  connection: boolean;
}

/**
 * What the mock remembers between requests. Tests run in one worker against one mock process, so
 * each spec resets it first (`POST /__mock/reset`) and no test sees another's writes.
 */
export interface MockState {
  users: Map<string, UserResponse>;
  passwords: Map<string, string>;
  /** Workspaces each user belongs to, by id. */
  memberOf: Map<string, Set<string>>;
  /** Every workspace, the fixtures and the ones tests create. */
  workspaces: Map<string, WorkspaceSummary>;
  /** Who owns which created workspace (fixture roles come from the summary itself). */
  owners: Map<string, string>;
  onboarding: Map<string, Onboarding>;
  preferences: Map<string, PreferencesResponse>;
  apiKeys: Map<string, ApiKeyItem[]>;
  notifications: Map<string, NotificationResponse[]>;
  /** Workspace creates by `user:Idempotency-Key`, so a retry returns the first one (teams.md). */
  creates: Map<string, WorkspaceSummary>;
  /** Phase 2: each workspace's roster, invites, links, grants and settings. */
  data: Map<string, WorkspaceData>;
  /** Share-link redemptions by Idempotency-Key, so a retry spends no second use. */
  redemptions: Map<
    string,
    ShareLinkResponse & {
      guest_session_token: string;
      token_type: "bearer";
      redemption: {
        id: string;
        redeemed_at: string;
        expires_at: string | null;
        idempotency_key: string | null;
        idempotent_replay: boolean;
        resumed_session: boolean;
      };
    }
  >;
  /** Paths a test made answer `503`, for the server's reads and the browser's alike. */
  failing: Set<string>;
  /** Phase 3: every workspace's connections, newest last; tests create, change and delete them. */
  connections: ConnectionResponse[];
  /** Heartbeats received, by connection id, so a test can count them. */
  heartbeats: Map<string, number>;
  /** `limits.can_keep_alive` as the workspace plan says it (D8); a test can turn it off. */
  canKeepAlive: boolean;
}

const clone = <T>(value: T): T => structuredClone(value);

function fresh(): MockState {
  const all = [signedInUser, superadmin, onboardingIncomplete, slotless];
  return {
    users: new Map(all.map((u) => [u.id, clone(u)])),
    passwords: new Map(all.map((u) => [u.id, PASSWORD])),
    memberOf: new Map([
      [signedInUser.id, new Set(Object.values(workspaces).map((w) => w.id))],
      [slotless.id, new Set([workspaces.owner.id])],
      [onboardingIncomplete.id, new Set([workspaces.owner.id])],
    ]),
    workspaces: new Map(
      [...Object.values(workspaces), invitedWorkspace].map((w) => [w.id, clone(w)])
    ),
    owners: new Map(),
    onboarding: new Map([[onboardingIncomplete.id, { name: false, connection: true }]]),
    preferences: new Map(),
    apiKeys: new Map([[signedInUser.id, clone(apiKeys)]]),
    notifications: new Map([[signedInUser.id, notificationRows()]]),
    creates: new Map(),
    data: new Map(),
    redemptions: new Map(),
    failing: new Set(),
    connections: [readWriteConnection, readOnlyConnection, baselineRequiredConnection].map(clone),
    heartbeats: new Map(),
    canKeepAlive: true,
  };
}

export let state = fresh();

export function resetState(): void {
  state = fresh();
}

/** The workspace's data, made from the fixtures for the role the signed-in user holds there. */
export function dataOf(workspaceId: string): WorkspaceData {
  let found = state.data.get(workspaceId);
  if (!found) {
    const role = state.workspaces.get(workspaceId)?.role ?? "viewer";
    found = {
      members: rosterFor(role),
      invites: invitesFor().map((invite, i) => ({ ...invite, token: `invite-${i}` })),
      shareLinks: shareLinksFor(workspaceId),
      grants: grantsFor(workspaceId),
      policy: { require_verify_full_on_connections: false, require_ca_bundle_pinned: false },
      caFingerprint: null,
      defaultSchema: null,
      subdomain: null,
    };
    state.data.set(workspaceId, found);
  }
  return found;
}

/**
 * The workspaces a user belongs to, with the role they hold there: the roster's role once a test
 * has touched the workspace (a transfer or a role change), the fixture's otherwise.
 */
export function workspacesOf(userId: string): WorkspaceSummary[] {
  const mine = state.memberOf.get(userId) ?? new Set<string>();
  return [...state.workspaces.values()]
    .filter((w) => mine.has(w.id))
    .map((w) => {
      const owner = state.owners.get(w.id);
      if (owner) return { ...w, role: owner === userId ? "owner" : "viewer" };
      const held = state.data.get(w.id)?.members.find((m) => m.user_id === userId)?.role;
      return held ? { ...w, role: held } : w;
    });
}

export function preferencesOf(userId: string): PreferencesResponse {
  let found = state.preferences.get(userId);
  if (!found) {
    found = clone(defaultPreferences);
    state.preferences.set(userId, found);
  }
  return found;
}

export function onboardingOf(userId: string) {
  const user = state.users.get(userId);
  const steps = state.onboarding.get(userId) ?? { name: true, connection: true };
  const list = [
    { key: "name" as const, done: steps.name },
    { key: "connection" as const, done: steps.connection },
  ];
  const next = list.find((s) => !s.done)?.key ?? null;
  return {
    complete: next === null,
    completed_at: user?.onboarding_completed_at ?? null,
    next_step: next,
    steps: list,
  };
}
