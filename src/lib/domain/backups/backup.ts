import type {
  BackupListItem,
  PlanCode,
  RestoreSessionState,
  StorageConfigRequest,
} from "#lib/api/index.ts";

export const PRE_RESTORE_LABEL_PREFIX = "pre-restore-";
export const PRE_RESTORE_SNAPSHOT_TTL_MS = 24 * 60 * 60 * 1000;

export type StorageProvider = StorageConfigRequest["provider"];

export interface StorageProviderRules {
  regionMode: "required" | "optional" | "ignored";
  accountIdRequired: boolean;
  endpointMode: "required" | "ignored";
  defaultForcePathStyle: boolean;
  allowSkipVerifySsl: boolean;
}

export const STORAGE_PROVIDER_RULES = {
  aws: {
    regionMode: "required",
    accountIdRequired: false,
    endpointMode: "ignored",
    defaultForcePathStyle: false,
    allowSkipVerifySsl: false,
  },
  b2: {
    regionMode: "required",
    accountIdRequired: false,
    endpointMode: "ignored",
    defaultForcePathStyle: false,
    allowSkipVerifySsl: false,
  },
  wasabi: {
    regionMode: "required",
    accountIdRequired: false,
    endpointMode: "ignored",
    defaultForcePathStyle: false,
    allowSkipVerifySsl: false,
  },
  r2: {
    regionMode: "ignored",
    accountIdRequired: true,
    endpointMode: "ignored",
    defaultForcePathStyle: false,
    allowSkipVerifySsl: false,
  },
  minio: {
    regionMode: "optional",
    accountIdRequired: false,
    endpointMode: "required",
    defaultForcePathStyle: true,
    allowSkipVerifySsl: true,
  },
  self_hosted: {
    regionMode: "optional",
    accountIdRequired: false,
    endpointMode: "required",
    defaultForcePathStyle: true,
    allowSkipVerifySsl: true,
  },
} satisfies Record<StorageProvider, StorageProviderRules>;

export interface StorageConfigDraft {
  provider: StorageProvider;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  region?: string | null;
  accountId?: string | null;
  endpoint?: string | null;
  forcePathStyle?: boolean | null;
  verifySsl?: boolean;
}

/**
 * Strips provider-irrelevant fields and enforces `verify_ssl` rules so `PUT /backups/storage`
 * receives the exact fields that provider uses (`src/docs/api/backups.md`).
 */
export function buildStorageConfigRequest(draft: StorageConfigDraft): StorageConfigRequest {
  const rules = STORAGE_PROVIDER_RULES[draft.provider];
  const regionText = draft.region?.trim() || null;
  const accountIdText = draft.accountId?.trim() || null;
  const endpointText = draft.endpoint?.trim() || null;

  return {
    provider: draft.provider,
    bucket: draft.bucket.trim(),
    access_key_id: draft.accessKeyId.trim(),
    secret_access_key: draft.secretAccessKey,
    region: rules.regionMode === "ignored" ? null : regionText,
    account_id: rules.accountIdRequired ? accountIdText : null,
    endpoint: rules.endpointMode === "required" ? endpointText : null,
    force_path_style: draft.forcePathStyle ?? rules.defaultForcePathStyle,
    verify_ssl: rules.allowSkipVerifySsl ? (draft.verifySsl ?? true) : true,
  };
}

export type SchedulePresetId = "every_15m" | "hourly" | "every_6h" | "daily_2am" | "weekly_sunday";

export interface SchedulePreset {
  id: SchedulePresetId;
  cron: string;
  intervalMinutes: number;
}

export const BACKUP_SCHEDULE_PRESETS: readonly SchedulePreset[] = [
  { id: "every_15m", cron: "*/15 * * * *", intervalMinutes: 15 },
  { id: "hourly", cron: "0 * * * *", intervalMinutes: 60 },
  { id: "every_6h", cron: "0 */6 * * *", intervalMinutes: 360 },
  { id: "daily_2am", cron: "0 2 * * *", intervalMinutes: 1440 },
  { id: "weekly_sunday", cron: "0 2 * * 0", intervalMinutes: 10080 },
];

const MIN_INTERVAL_BY_PLAN: Record<PlanCode, number | null> = {
  explorer: null,
  team: 360,
  business: 60,
  enterprise: 15,
};

/** Minimum automated backup cadence allowed on `tier`, or `null` when schedules are blocked. */
export function minScheduleIntervalMinutes(
  tier: PlanCode | string | null | undefined
): number | null {
  if (!tier || !(tier in MIN_INTERVAL_BY_PLAN)) return null;
  return MIN_INTERVAL_BY_PLAN[tier as PlanCode];
}

export function allowedSchedulePresets(
  tier: PlanCode | string | null | undefined
): SchedulePreset[] {
  const minMinutes = minScheduleIntervalMinutes(tier);
  if (minMinutes === null) return [];
  return BACKUP_SCHEDULE_PRESETS.filter((preset) => preset.intervalMinutes >= minMinutes);
}

/**
 * Backend labels pre-restore snapshots `pre-restore-{session_id.hex[:8]}` (`src/docs/api/backups.md`).
 */
export function preRestoreSnapshotLabel(sessionId: string): string {
  const hex = sessionId.replace(/-/g, "").toLowerCase().slice(0, 8);
  return `${PRE_RESTORE_LABEL_PREFIX}${hex}`;
}

export function findStagedSnapshot(
  backups: readonly BackupListItem[],
  sessionId: string
): BackupListItem | null {
  const expected = preRestoreSnapshotLabel(sessionId);
  const matches = backups.filter((item) => item.label === expected && item.status === "completed");
  if (matches.length === 0) return null;
  matches.sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
  return matches[0] ?? null;
}

export interface SnapshotTtlStatus {
  expiresAtMs: number;
  remainingMs: number;
  expired: boolean;
}

export function snapshotTtlStatus(
  stagedAtIso: string | null | undefined,
  nowMs = Date.now()
): SnapshotTtlStatus | null {
  if (!stagedAtIso) return null;
  const stagedAtMs = Date.parse(stagedAtIso);
  if (Number.isNaN(stagedAtMs)) return null;
  const expiresAtMs = stagedAtMs + PRE_RESTORE_SNAPSHOT_TTL_MS;
  const remainingMs = Math.max(0, expiresAtMs - nowMs);
  return {
    expiresAtMs,
    remainingMs,
    expired: nowMs >= expiresAtMs,
  };
}

// Per src/docs/api/backups.md:138, `recovery_required -> aborted` is a legal transition,
// so only committed/aborted states are terminal.
export const RESTORE_SESSION_TERMINAL_STATES = new Set<RestoreSessionState>([
  "committed",
  "aborted",
  "aborted_snapshot_expired",
]);

export function isRestoreSessionTerminal(state: RestoreSessionState): boolean {
  return RESTORE_SESSION_TERMINAL_STATES.has(state);
}

export function extractDownloadFilename(headers: Headers, fallback: string): string {
  const disposition = headers.get("content-disposition");
  if (!disposition) return fallback;
  const star = /filename\*=UTF-8''([^;\r\n]+)/i.exec(disposition);
  if (star?.[1]) {
    try {
      const decoded = decodeURIComponent(star[1].trim().replace(/^["']|["']$/g, ""));
      const leaf = decoded.split(/[\\/]/).pop();
      if (leaf) return leaf;
    } catch {
      // Fall through to plain filename header parameter.
    }
  }
  const plain = /filename=(?:"([^"]+)"|([^;\r\n]+))/i.exec(disposition);
  const candidate = (plain?.[1] ?? plain?.[2] ?? "").trim();
  const leaf = candidate.split(/[\\/]/).pop();
  return leaf || fallback;
}

/** Computes lowercase hex SHA-256 over a backup download stream or Blob via Web Crypto. */
export async function hashBlobSha256(input: Blob | ArrayBuffer | ArrayBufferView): Promise<string> {
  let bytes: ArrayBuffer;
  if (input instanceof Blob) {
    bytes = await input.arrayBuffer();
  } else if (input instanceof ArrayBuffer) {
    bytes = input;
  } else {
    const copy = new Uint8Array(input.byteLength);
    copy.set(new Uint8Array(input.buffer, input.byteOffset, input.byteLength));
    bytes = copy.buffer;
  }
  const digest = await globalThis.crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}
