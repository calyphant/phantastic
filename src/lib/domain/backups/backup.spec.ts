import { describe, expect, it } from "vitest";
import type { BackupListItem } from "#lib/api/index.ts";
import {
  allowedSchedulePresets,
  buildStorageConfigRequest,
  extractDownloadFilename,
  findStagedSnapshot,
  hashBlobSha256,
  isRestoreSessionTerminal,
  minScheduleIntervalMinutes,
  PRE_RESTORE_SNAPSHOT_TTL_MS,
  preRestoreSnapshotLabel,
  snapshotTtlStatus,
} from "./backup.ts";

describe("backup schedule limits", () => {
  it("enforces tier minimums from src/docs/api/backups.md", () => {
    expect(minScheduleIntervalMinutes("explorer")).toBeNull();
    expect(minScheduleIntervalMinutes(null)).toBeNull();
    expect(minScheduleIntervalMinutes("team")).toBe(360);
    expect(minScheduleIntervalMinutes("business")).toBe(60);
    expect(minScheduleIntervalMinutes("enterprise")).toBe(15);

    expect(allowedSchedulePresets("explorer")).toEqual([]);
    expect(allowedSchedulePresets("team").map((p) => p.id)).toEqual([
      "every_6h",
      "daily_2am",
      "weekly_sunday",
    ]);
    expect(allowedSchedulePresets("business").map((p) => p.id)).toEqual([
      "hourly",
      "every_6h",
      "daily_2am",
      "weekly_sunday",
    ]);
    expect(allowedSchedulePresets("enterprise")).toHaveLength(5);
  });
});

describe("buildStorageConfigRequest", () => {
  it("keeps provider-specific fields and forces verify_ssl=true outside minio/self_hosted", () => {
    expect(
      buildStorageConfigRequest({
        provider: "r2",
        bucket: "my-bucket",
        accessKeyId: "ak",
        secretAccessKey: "sk",
        region: "us-east-1",
        accountId: "cf-acct",
        endpoint: "https://ignored.example",
        verifySsl: false,
      })
    ).toEqual({
      provider: "r2",
      bucket: "my-bucket",
      access_key_id: "ak",
      secret_access_key: "sk",
      region: null,
      account_id: "cf-acct",
      endpoint: null,
      force_path_style: false,
      verify_ssl: true,
    });

    expect(
      buildStorageConfigRequest({
        provider: "minio",
        bucket: "local",
        accessKeyId: "ak",
        secretAccessKey: "sk",
        endpoint: "https://minio.example:9000",
        verifySsl: false,
      })
    ).toEqual({
      provider: "minio",
      bucket: "local",
      access_key_id: "ak",
      secret_access_key: "sk",
      region: null,
      account_id: null,
      endpoint: "https://minio.example:9000",
      force_path_style: true,
      verify_ssl: false,
    });
  });
});

describe("pre-restore snapshot helpers", () => {
  it("derives pre-restore-{hex8} labels and finds the newest match", () => {
    const sessionId = "00000000-1234-4000-8000-000000000601";
    expect(preRestoreSnapshotLabel(sessionId)).toBe("pre-restore-00000000");

    const list: BackupListItem[] = [
      {
        id: "b-old",
        label: "pre-restore-00000000",
        status: "completed",
        format: "sql",
        part_count: 1,
        privilege_warnings: [],
        schema_order_index: 0,
        created_at: "2026-12-30T08:00:00Z",
      },
      {
        id: "b-new",
        label: "pre-restore-00000000",
        status: "completed",
        format: "sql",
        part_count: 1,
        privilege_warnings: [],
        schema_order_index: 0,
        created_at: "2026-12-30T09:00:00Z",
      },
      {
        id: "b-failed-newest",
        label: "pre-restore-00000000",
        status: "failed",
        format: "sql",
        part_count: 1,
        privilege_warnings: [],
        schema_order_index: 0,
        created_at: "2026-12-30T10:00:00Z",
      },
    ];
    expect(findStagedSnapshot(list, sessionId)?.id).toBe("b-new");
  });

  it("tracks the 24h TTL warning window", () => {
    const start = Date.parse("2026-12-30T10:00:00Z");
    const status = snapshotTtlStatus("2026-12-30T10:00:00Z", start + 60_000);
    expect(status?.expired).toBe(false);
    expect(status?.remainingMs).toBe(PRE_RESTORE_SNAPSHOT_TTL_MS - 60_000);
    expect(
      snapshotTtlStatus("2026-12-30T10:00:00Z", start + PRE_RESTORE_SNAPSHOT_TTL_MS)?.expired
    ).toBe(true);
  });

  it("identifies terminal restore session states", () => {
    expect(isRestoreSessionTerminal("committed")).toBe(true);
    expect(isRestoreSessionTerminal("aborted")).toBe(true);
    expect(isRestoreSessionTerminal("aborted_snapshot_expired")).toBe(true);
    expect(isRestoreSessionTerminal("recovery_required")).toBe(false);
    expect(isRestoreSessionTerminal("applying")).toBe(false);
    expect(isRestoreSessionTerminal("needs_decision")).toBe(false);
  });
});

describe("download and sha256 helpers", () => {
  it("extracts download filename safely", () => {
    expect(
      extractDownloadFilename(
        new Headers({ "content-disposition": 'attachment; filename="backup_1.calyph.gz"' }),
        "fallback.gz"
      )
    ).toBe("backup_1.calyph.gz");
    expect(
      extractDownloadFilename(
        new Headers({ "content-disposition": "attachment; filename*=UTF-8''snap%201.sql.gz" }),
        "fallback.gz"
      )
    ).toBe("snap 1.sql.gz");
    expect(extractDownloadFilename(new Headers(), "fallback.gz")).toBe("fallback.gz");
  });

  it("hashes bytes to lowercase SHA-256 hex", async () => {
    const bytes = new TextEncoder().encode("abc");
    const hash = await hashBlobSha256(bytes);
    expect(hash).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  });
});
