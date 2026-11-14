# src/lib/viewmodels/backups.ts

- BackupBlocker · interface · L21-L25 — interface BackupBlocker
- BackupStatusKind · type · L27-L28 — type BackupStatusKind = "pending" | "running" | "completed" | "failed" | "restored" | "unknown";
- BackupStatusView · interface · L30-L35 — interface BackupStatusView
- BackupCapabilities · interface · L37-L45 — interface BackupCapabilities
- BackupViewModel · interface · L47-L61 — interface BackupViewModel
- toBackupStatusView · function · L63-L78 — function toBackupStatusView(status: string): BackupStatusView
- formatLabelFor · function · L80-L89 — function formatLabelFor(format: BackupsBackupRecord["format"]): string
- toBackupViewModel · function · L91-L141 — function toBackupViewModel(record: BackupsBackupRecord): BackupViewModel
- RestoreActionKind · type · L145-L145 — type RestoreActionKind = "handpick" | "diff_and_reconcile" | "rewind_then_restore";
- RestoreActionView · interface · L147-L153 — interface RestoreActionView
- toRestoreActionViews · function · L161-L178 — function toRestoreActionViews(actions: BackupsRestoreProposalAction[]): RestoreActionView[]
- HealthBadgeKind · type · L184-L185 — type HealthBadgeKind = "restores_cleanly" | "present_verified" | "unreachable" | "none" | "unknown";
- HealthBadge · interface · L187-L191 — interface HealthBadge
- liteOutcomeToBadge · function · L193-L212 — function liteOutcomeToBadge( outcome: BackupsHealthCheckOutcome, caveat: string | null ): HealthBadge
- toHealthBadge · function · L214-L232 — function toHealthBadge(health: BackupsHealthResponse): HealthBadge
- SessionStateKind · type · L236-L236 — type SessionStateKind = BackupsRestoreSessionState | "unknown";
- toSessionStateKind · function · L238-L255 — function toSessionStateKind(state: string): SessionStateKind
- isSessionTerminal · function · L258-L265 — function isSessionTerminal(state: SessionStateKind): boolean
