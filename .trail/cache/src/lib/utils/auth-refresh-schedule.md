# src/lib/utils/auth-refresh-schedule.ts

- tokenExpiresInMs · function · L13-L22 — function tokenExpiresInMs(rawToken: string | null): number | null
- RefreshScope · type · L24-L24 — type RefreshScope = "account" | "workspace";
- RefreshSchedule · interface · L26-L29 — interface RefreshSchedule
- planTokenRefresh · function · L36-L59 — function planTokenRefresh( accountToken: string | null, workspaceToken: string | null ): RefreshSchedule
