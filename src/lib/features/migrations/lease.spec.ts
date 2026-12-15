import { describe, expect, it } from "vitest";
import { leaseFree, leaseHeld, migrationRow } from "#lib/testing/api/fixtures/migrations.ts";
import { combineLease } from "./lease.svelte.ts";

// Phase 6 task 12 (D8): the three sources of the lease, joined.

const held = {
  applying: true,
  is_current_migration: false,
  migration_id: "m",
  migration_version: "v3",
  started_at: "2026-12-08T09:00:00Z",
  task_id: "t1",
  user_id: null,
};

describe("combineLease", () => {
  it("is off when nothing says applying", () => {
    expect(combineLease({ status: leaseFree, statusAt: 10, started: null, rows: [] })).toEqual({
      applying: false,
    });
  });

  it("reads the apply status with its holder", () => {
    expect(combineLease({ status: leaseHeld, statusAt: 10, started: null, rows: [] })).toEqual({
      applying: true,
      migrationVersion: leaseHeld.migration_version,
      startedAt: leaseHeld.started_at,
    });
  });

  it("turns on from a frame that came after the last read, and keeps it until a newer read", () => {
    const started = { version: "v7", at: 20 };
    expect(combineLease({ status: leaseFree, statusAt: 10, started, rows: [] }).applying).toBe(
      true
    );
    // The re-read after the finishing frame says it is over.
    expect(combineLease({ status: leaseFree, statusAt: 30, started, rows: [] }).applying).toBe(
      false
    );
  });

  it("turns on from a loaded row's lease state", () => {
    const rows = [migrationRow(1), migrationRow(2, { apply_lease_state: held })];
    expect(combineLease({ status: leaseFree, statusAt: 10, started: null, rows })).toEqual({
      applying: true,
      migrationVersion: "v3",
      startedAt: "2026-12-08T09:00:00Z",
    });
  });
});
