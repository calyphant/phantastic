import { describe, expect, it, vi } from "vitest";
import type { Client } from "#lib/api/index.ts";
import { NewMigrationForm } from "./create.svelte.ts";

// Phase 6 task 41 (D18): Create waits for a passing validation of the SQL now in the editor,
// editing the SQL makes the answer stale, each action is one flight, `generated_by` is `manual`,
// no skip flag is sent, and an empty down SQL is sent as null.

vi.mock("#lib/api/index.ts", async (actual) => {
  const real = await actual<typeof import("#lib/api/index.ts")>();
  return {
    ...real,
    validateMigration: vi.fn(),
    createMigration: vi.fn(),
  };
});
const api = await import("#lib/api/index.ts");
const validate = vi.mocked(api.validateMigration);
const create = vi.mocked(api.createMigration);

const form = () =>
  new NewMigrationForm(
    () => ({}) as Client,
    () => "conn"
  );

describe("NewMigrationForm", () => {
  it("allows Create only after a passing validation of the current SQL", async () => {
    validate.mockResolvedValue({ syntax_valid: true });
    const f = form();
    f.label = "Add note";
    f.upSql = "ALTER TABLE t ADD COLUMN n text;";
    expect(f.canCreate).toBe(false);
    await f.validate();
    expect(f.canCreate).toBe(true);
    f.upSql += " ";
    expect(f.validation).toBeNull();
    expect(f.canCreate).toBe(false);
  });

  it("shows the server's validation error and never creates on it", async () => {
    validate.mockResolvedValue({
      syntax_valid: false,
      validation_error: "syntax error at or near",
    });
    const f = form();
    f.label = "Bad";
    f.upSql = "ALTER TABL t;";
    await f.validate();
    expect(f.validation).toEqual({
      sql: "ALTER TABL t;",
      valid: false,
      error: "syntax error at or near",
    });
    expect(f.canCreate).toBe(false);
    expect(await f.create()).toBeNull();
  });

  it("sends one validation at a time and creates with manual origin and null down SQL", async () => {
    let finish!: (value: { syntax_valid: boolean }) => void;
    validate.mockReset().mockReturnValue(new Promise((resolve) => (finish = resolve)));
    create.mockReset().mockResolvedValue({ id: "new" } as never);
    const f = form();
    f.label = "  Add note  ";
    f.upSql = "SELECT 1;";
    const first = f.validate();
    void f.validate();
    finish({ syntax_valid: true });
    await first;
    expect(validate).toHaveBeenCalledTimes(1);
    expect(f.noDown).toBe(true);
    expect(await f.create()).toEqual({ id: "new" });
    expect(create.mock.calls[0]?.[2]).toEqual({
      label: "Add note",
      up_sql: "SELECT 1;",
      down_sql: null,
      generated_by: "manual",
    });
  });

  it("names a missing or long label", () => {
    const f = form();
    expect(f.labelProblem).toMatch(/name/i);
    f.label = "x".repeat(256);
    expect(f.labelProblem).toMatch(/255/);
  });
});
