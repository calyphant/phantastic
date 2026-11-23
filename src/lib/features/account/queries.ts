import {
  ACCOUNT,
  browserClient,
  getMe,
  getOnboarding,
  getPreferences,
  listAvatarOptions,
  listMyApiKeys,
  type ApiKeyItem,
  type OnboardingResponse,
  type PreferencesResponse,
  type UserResponse,
} from "#lib/api/index.ts";
import { seedFromLoad } from "#lib/features/query/seed.ts";
import { accountKeys } from "./keys.ts";

// Query options for the person's own data. Each is seeded from the page's `load` when it has one
// (C3), and every read goes through the account-scoped client (F3).

/** What a `load` hands over to seed a query: the data and when the server read it. */
export interface Seed<T> {
  data: T;
  loadedAt: number;
}

const seeded = <T>(seed?: Seed<T>) => (seed ? seedFromLoad(seed.data, seed.loadedAt) : {});

export const meQuery = (seed?: Seed<UserResponse>) => ({
  queryKey: accountKeys.me(),
  queryFn: () => getMe(browserClient(ACCOUNT)),
  ...seeded(seed),
});

export const onboardingQuery = (seed?: Seed<OnboardingResponse>) => ({
  queryKey: accountKeys.onboarding(),
  queryFn: ({ signal }: { signal: AbortSignal }) => getOnboarding(browserClient(ACCOUNT), signal),
  ...seeded(seed),
});

export const preferencesQuery = (seed?: Seed<PreferencesResponse>) => ({
  queryKey: accountKeys.preferences(),
  queryFn: ({ signal }: { signal: AbortSignal }) => getPreferences(browserClient(ACCOUNT), signal),
  ...seeded(seed),
});

export const avatarOptionsQuery = () => ({
  queryKey: accountKeys.avatarOptions(),
  queryFn: ({ signal }: { signal: AbortSignal }) =>
    listAvatarOptions(browserClient(ACCOUNT), signal),
  // The platform set changes with a release, not during a visit.
  staleTime: 10 * 60_000,
});

export const apiKeysQuery = (seed?: Seed<ApiKeyItem[]>) => ({
  queryKey: accountKeys.apiKeys(),
  queryFn: ({ signal }: { signal: AbortSignal }) => listMyApiKeys(browserClient(ACCOUNT), signal),
  ...seeded(seed),
});
