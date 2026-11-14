# src/lib/utils/jwt.ts

- JwtClaims · interface · L1-L9 — interface JwtClaims
- decodeBase64Url · function · L11-L23 — function decodeBase64Url(input: string): string | null
- decodeJwtClaims · function · L25-L40 — function decodeJwtClaims(token: string): JwtClaims | null
- isTokenExpired · function · L42-L46 — function isTokenExpired(claims: Pick<JwtClaims, "exp">, clockSkewSeconds = 0): boolean
