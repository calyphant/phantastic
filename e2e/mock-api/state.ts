import type {
  ApiKeyItem,
  NotificationResponse,
  PreferencesResponse,
  UserResponse,
  WorkspaceSummary,
} from "#lib/api/index.ts";
import {
  apiKeys,
  defaultPreferences,
  notificationRows,
} from "#lib/testing/api/fixtures/account.ts";
import { workspaces } from "#lib/testing/api/fixtures/teams.ts";
import {
  onboardingIncomplete,
  signedInUser,
  slotless,
  superadmin,
} from "#lib/testing/api/fixtures/users.ts";

/** Every e2e user may sign in with this password unless a test changed theirs. */
export const PASSWORD = "correct horse battery staple";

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
    workspaces: new Map(Object.values(workspaces).map((w) => [w.id, clone(w)])),
    owners: new Map(),
    onboarding: new Map([[onboardingIncomplete.id, { name: false, connection: true }]]),
    preferences: new Map(),
    apiKeys: new Map([[signedInUser.id, clone(apiKeys)]]),
    notifications: new Map([[signedInUser.id, notificationRows()]]),
    creates: new Map(),
  };
}

export let state = fresh();

export function resetState(): void {
  state = fresh();
}

/** The workspaces a user belongs to, with the role they hold there. */
export function workspacesOf(userId: string): WorkspaceSummary[] {
  const mine = state.memberOf.get(userId) ?? new Set<string>();
  return [...state.workspaces.values()]
    .filter((w) => mine.has(w.id))
    .map((w) => {
      const owner = state.owners.get(w.id);
      return owner ? { ...w, role: owner === userId ? "owner" : "viewer" } : w;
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
