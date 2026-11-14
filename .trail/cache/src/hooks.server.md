# src/hooks.server.ts

- userFromClaims · function · L22-L30 — function userFromClaims(claims: ReturnType<typeof decodeJwtClaims>)
- setCookieFromTokens · function · L32-L56 — function setCookieFromTokens( event: Parameters<Handle>[0]["event"], tokens: AuthTokens, remember: boolean, scope: "account" | "current" )
- serverRefresh · function · L58-L83 — async function serverRefresh( event: Parameters<Handle>[0]["event"], refreshToken: string, workspaceId?: string ): Promise<AuthTokens | null>
- sessionHandle · function · L85-L120 — sessionHandle: Handle = async ({ event, resolve })
