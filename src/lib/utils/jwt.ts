export interface JwtClaims {
  sub: string;
  email?: string;
  tier?: string;
  is_superadmin?: boolean;
  exp?: number;
  iat?: number;
  nbf?: number;
  [key: string]: unknown;
}

function decodeBase64Url(input: string): string | null {
  const base64 = input.replace(/-/g, "+").replace(/_/g, "/");
  const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);

  try {
    if (typeof atob === "function") {
      return atob(padded);
    }
    return Buffer.from(padded, "base64").toString("utf8");
  } catch {
    return null;
  }
}

export function decodeJwtClaims(token: string): JwtClaims | null {
  const parts = token.split(".");
  if (parts.length !== 3) return null;

  const payload = decodeBase64Url(parts[1]);
  if (!payload) return null;

  try {
    const parsed = JSON.parse(payload) as JwtClaims;
    if (!parsed || typeof parsed !== "object") return null;
    if (!parsed.sub || typeof parsed.sub !== "string") return null;
    return parsed;
  } catch {
    return null;
  }
}

export function isTokenExpired(claims: Pick<JwtClaims, "exp">, clockSkewSeconds = 0): boolean {
  if (!claims.exp || typeof claims.exp !== "number") return false;
  const now = Math.floor(Date.now() / 1000);
  return claims.exp <= now + clockSkewSeconds;
}
