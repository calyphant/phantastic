/**
 * src/lib/states/schema-editor.svelte.ts
 *
 * Schema editor session state. Tracks the active snapshot for auto-migration,
 * pending two-phase confirmation tokens, and any extensions_required warnings
 * that came back from DDL operations.
 *
 * Lifecycle:
 *   1. Open editor → call schemaEditorState.startSession(connectionId, token)
 *      This captures a snapshot for auto-migration.
 *   2. User makes DDL edits (each call goes through schema API).
 *   3. If SqlPreviewResponse.extensions_required is non-empty, set pendingExtensions
 *      so the UI can show an install prompt before proceeding.
 *   4. If SqlPreviewResponse.requires_confirmation is true, store confirm_token
 *      via schemaEditorState.setPendingConfirm() so the UI can show a modal.
 *   5. User clicks "Generate Migration" → call schemaEditorState.generateMigration(label).
 */

import type { SnapshotResponse, AutoMigrateResponse, SqlPreviewResponse } from "$lib/api/types.js";

type PendingConfirm = {
  confirmToken: string;
  sql: string[];
  /** The operation to retry with confirmed=true once user approves. */
  onConfirm: () => Promise<void>;
  onCancel?: () => void;
};

export const schemaEditorState = $state({
  snapshot: null as SnapshotResponse | null,
  /** When false, auto-migrate is unavailable. Editor still opens normally. */
  snapshotAvailable: false,

  /** Last DDL result — inspected for extensions_required and requires_confirmation. */
  lastDdlResult: null as SqlPreviewResponse | null,

  /**
   * Non-empty when the last DDL response required extensions not yet installed.
   * Show an "Install Extensions" prompt and clear this once resolved.
   */
  pendingExtensions: [] as string[],

  /**
   * Non-null when the last DDL response needs two-phase confirmation.
   * Show a SQL review modal; call onConfirm() when user approves.
   */
  pendingConfirm: null as PendingConfirm | null,

  generating: false,
  lastMigration: null as AutoMigrateResponse | null,
  error: null as string | null,

  _connectionId: null as string | null,
  _token: null as string | null,

  // ── Session ────────────────────────────────────────────────────────────

  async startSession(connectionId: string, token: string): Promise<void> {
    schemaEditorState._connectionId = connectionId;
    schemaEditorState._token = token;
    schemaEditorState.snapshot = null;
    schemaEditorState.snapshotAvailable = false;
    schemaEditorState.error = null;

    const { schema } = await import("$lib/api/index.js");
    const result = await schema.captureSnapshot(connectionId, "public", { token });
    if (result.ok) {
      schemaEditorState.snapshot = result.data;
      // redis_available=false means snapshot wasn't stored — skip auto-migrate
      schemaEditorState.snapshotAvailable = result.data.redis_available;
    }
    // Never block the editor on snapshot failure
  },

  // ── DDL result handling ────────────────────────────────────────────────

  /**
   * Call this after every DDL API response.
   * Surfaces extensions_required and requires_confirmation to the UI.
   * Returns true if the operation can proceed immediately, false if it needs
   * the user to install extensions or confirm the SQL first.
   */
  handleDdlResult(
    result: SqlPreviewResponse,
    onConfirm: () => Promise<void>,
    onCancel?: () => void,
  ): boolean {
    schemaEditorState.lastDdlResult = result;

    if (result.extensions_required.length > 0) {
      schemaEditorState.pendingExtensions = result.extensions_required;
      return false;
    }

    if (result.requires_confirmation && result.confirm_token) {
      schemaEditorState.pendingConfirm = {
        confirmToken: result.confirm_token,
        sql: result.sql,
        onConfirm,
        onCancel,
      };
      return false;
    }

    return true;
  },

  clearPendingExtensions(): void {
    schemaEditorState.pendingExtensions = [];
  },

  clearPendingConfirm(): void {
    schemaEditorState.pendingConfirm = null;
  },

  // ── Auto-migration ─────────────────────────────────────────────────────

  async generateMigration(label: string): Promise<AutoMigrateResponse | null> {
    if (!schemaEditorState.snapshot || !schemaEditorState.snapshotAvailable) return null;
    if (!schemaEditorState._connectionId || !schemaEditorState._token) return null;

    schemaEditorState.generating = true;
    schemaEditorState.error = null;
    try {
      const { schema } = await import("$lib/api/index.js");
      const result = await schema.autoMigrate(
        schemaEditorState._connectionId,
        { snapshot_id: schemaEditorState.snapshot.snapshot_id, label },
        { token: schemaEditorState._token },
      );
      if (result.ok) {
        schemaEditorState.lastMigration = result.data;
        return result.data;
      } else {
        schemaEditorState.error = result.error.error;
        return null;
      }
    } finally {
      schemaEditorState.generating = false;
    }
  },
});
