# src/lib/utils/auth-cookies.ts

- broadcastSessionCleared · function · L11-L16 — function broadcastSessionCleared(): void
- PersistAuthTokenOptions · interface · L18-L21 — interface PersistAuthTokenOptions
- buildCookie · function · L23-L37 — function buildCookie(name: string, value: string, maxAgeSeconds?: number): string
- readAuthCookie · function · L39-L44 — function readAuthCookie(name: string): string | null
- readAccessToken · function · L46-L48 — function readAccessToken(): string | null
- readAccountAccessToken · function · L50-L52 — function readAccountAccessToken(): string | null
- readRefreshToken · function · L54-L56 — function readRefreshToken(): string | null
- readAuthRememberPreference · function · L58-L60 — function readAuthRememberPreference(): boolean
- persistAuthTokens · function · L62-L81 — function persistAuthTokens(tokens: AuthTokens, options: PersistAuthTokenOptions = {}): void
- clearAuthTokens · function · L83-L90 — function clearAuthTokens(): void
