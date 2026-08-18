import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import {
  MIGRATION_FAILURE_RECOVERY,
  migrationRecoveryFor,
  type MigrationRecoveryKey,
} from "./failure-recovery";

// Re-parse the classifier's MIGRATION_ERROR_CODES set from source so this test
// is the drift guard for todo task 2. Importing the runtime set would require
// exporting it purely for tests; parsing keeps the classifier's API surface
// unchanged and still fails the build if a code is added without a recovery row.
function readMigrationErrorCodesFromSource(): string[] {
  const here = dirname(fileURLToPath(import.meta.url));
  const source = readFileSync(
    resolve(here, "../../api/engine/migrations.ts"),
    "utf8"
  );
  const start = source.indexOf("const MIGRATION_ERROR_CODES");
  if (start === -1) throw new Error("MIGRATION_ERROR_CODES not found in migrations.ts");
  const end = source.indexOf("]);", start);
  if (end === -1) throw new Error("MIGRATION_ERROR_CODES closing bracket not found");
  const literals = source.slice(start, end).match(/"([a-z0-9_]+)"/g) ?? [];
  return literals.map((s) => s.slice(1, -1));
}

const MIGRATION_ERROR_CODES = readMigrationErrorCodesFromSource();

describe("MIGRATION_FAILURE_RECOVERY", () => {
  it("covers every value in MIGRATION_ERROR_CODES", () => {
    const missing = MIGRATION_ERROR_CODES.filter(
      (code) => !(code in MIGRATION_FAILURE_RECOVERY)
    );
    expect(missing).toEqual([]);
  });

  it("covers token_expired, validation, and unknown", () => {
    expect(MIGRATION_FAILURE_RECOVERY.token_expired).toBeDefined();
    expect(MIGRATION_FAILURE_RECOVERY.validation).toBeDefined();
    expect(MIGRATION_FAILURE_RECOVERY.unknown).toBeDefined();
  });

  it("declares no keys beyond MIGRATION_ERROR_CODES + {token_expired, validation, unknown}", () => {
    const allowed = new Set<string>([
      ...MIGRATION_ERROR_CODES,
      "token_expired",
      "validation",
      "unknown",
    ]);
    const extras = Object.keys(MIGRATION_FAILURE_RECOVERY).filter(
      (key) => !allowed.has(key)
    );
    expect(extras).toEqual([]);
  });

  it("gives every descriptor a non-empty surface, uiElement, and hint", () => {
    for (const [key, descriptor] of Object.entries(MIGRATION_FAILURE_RECOVERY)) {
      expect(descriptor.surface, `${key} surface`).toMatch(/\S/);
      expect(descriptor.uiElement, `${key} uiElement`).toMatch(/\S/);
      expect(descriptor.hint, `${key} hint`).toMatch(/\S/);
    }
  });

  it("keeps the map frozen against runtime mutation", () => {
    // Descriptors are the single SoT for recovery copy — any UI editing the map
    // at runtime would drift out of the surface map without leaving a trace.
    expect(() => {
      (MIGRATION_FAILURE_RECOVERY as Record<string, unknown>).new_key = {};
    }).toThrow();
  });
});

describe("migrationRecoveryFor", () => {
  it("returns the same descriptor as direct map access", () => {
    const key: MigrationRecoveryKey = "backup_required";
    expect(migrationRecoveryFor(key)).toBe(MIGRATION_FAILURE_RECOVERY[key]);
  });

  it("resolves token_expired even though it is outside MigrationFailureType", () => {
    expect(migrationRecoveryFor("token_expired").uiElement).toBe("Auth refresh handler");
  });
});
