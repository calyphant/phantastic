import type { TokenPair } from "$lib/types/auth";

type AuthUser = {
  id: string;
  email: string;
  full_name: string | null;
  tier: string;
  is_superadmin: boolean;
};

export const authState = $state({
  user: null as AuthUser | null,
  tokens: null as TokenPair | null,
  isLoading: false,
});

export function setSession(user: AuthUser, tokens: TokenPair) {
  authState.user = user;
  authState.tokens = tokens;
}

export function clearSession() {
  authState.user = null;
  authState.tokens = null;
}
