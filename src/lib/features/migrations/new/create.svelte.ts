import {
  createMigration,
  migrationRefusal,
  validateMigration,
  type Client,
  type MigrationResponse,
} from "#lib/api/index.ts";
import { m } from "#paraglide/messages.js";

// The new migration form's state (Phase 6 task 41, D18). Validate and Create each send one request
// at a time. Create is allowed only after `syntax_valid: true` for the exact SQL now in the editor;
// editing the SQL makes that answer stale, so it no longer counts. A refusal shows the server's
// words, or its code when it sent none. Nothing here is guessed from the SQL.

export const LABEL_MAX = 255;

interface Validation {
  /** The `up_sql` the answer is about. */
  sql: string;
  valid: boolean;
  error: string | null;
}

export class NewMigrationForm {
  label = $state("");
  upSql = $state("");
  downSql = $state("");
  #validation = $state.raw<Validation | null>(null);
  #validating = $state(false);
  #creating = $state(false);
  #problem = $state<string | null>(null);
  readonly #client: () => Client;
  readonly #connectionId: () => string;

  constructor(client: () => Client, connectionId: () => string) {
    this.#client = client;
    this.#connectionId = connectionId;
  }

  get validating(): boolean {
    return this.#validating;
  }
  get creating(): boolean {
    return this.#creating;
  }
  get problem(): string | null {
    return this.#problem;
  }

  /** The validation answer, only while it is about the SQL now in the editor. */
  get validation(): Validation | null {
    const v = this.#validation;
    return v && v.sql === this.upSql ? v : null;
  }

  get labelProblem(): string | null {
    const length = this.label.trim().length;
    if (length === 0) return m.migrations_new_label_required();
    if (length > LABEL_MAX) return m.migrations_new_label_too_long({ max: LABEL_MAX });
    return null;
  }

  get noDown(): boolean {
    return this.downSql.trim().length === 0;
  }

  get canValidate(): boolean {
    return this.upSql.trim().length > 0 && !this.#validating && !this.#creating;
  }

  get canCreate(): boolean {
    return (
      this.validation?.valid === true &&
      this.labelProblem === null &&
      !this.#validating &&
      !this.#creating
    );
  }

  async validate(signal?: AbortSignal): Promise<void> {
    if (!this.canValidate) return;
    const sql = this.upSql;
    this.#validating = true;
    this.#problem = null;
    try {
      const answer = await validateMigration(
        this.#client(),
        this.#connectionId(),
        { up_sql: sql },
        signal
      );
      if (signal?.aborted) return;
      this.#validation = {
        sql,
        valid: answer.syntax_valid,
        error: answer.syntax_valid ? null : (answer.validation_error ?? null),
      };
    } catch (error) {
      if (!signal?.aborted) this.#problem = refusalText(error);
    } finally {
      this.#validating = false;
    }
  }

  /** Create it; the new row on success, `null` when refused (the problem says why). */
  async create(signal?: AbortSignal): Promise<MigrationResponse | null> {
    if (!this.canCreate) return null;
    this.#creating = true;
    this.#problem = null;
    try {
      const down = this.downSql.trim();
      return await createMigration(
        this.#client(),
        this.#connectionId(),
        {
          label: this.label.trim(),
          up_sql: this.upSql,
          down_sql: down ? this.downSql : null,
          generated_by: "manual",
        },
        signal
      );
    } catch (error) {
      if (!signal?.aborted) this.#problem = refusalText(error);
      return null;
    } finally {
      this.#creating = false;
    }
  }
}

function refusalText(error: unknown): string {
  const refusal = migrationRefusal(error);
  return refusal ? refusal.message || refusal.code : m.error_network();
}
