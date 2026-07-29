import { toast } from "$lib/stores/toast.svelte";
import type {
  ApiFailure,
  SchemaAffectedObject,
  SchemaApi,
  SchemaApplyModeRequest,
  SchemaSqlPreviewResponse,
} from "$lib/api";
import { markSelfInitiatedSchemaChange } from "$lib/utils/schema-lifecycle";

export type SchemaMutationMode = "preview" | "apply" | "migration";

/**
 * Reports a failed schema mutation. Connections with migration governance enabled reject
 * apply-now (and default) mode with MIGRATION_REGISTRATION_REQUIRED — that's a routing
 * instruction from the backend, not a generic failure, so retry the same operation in
 * migration mode instead of dead-ending the user on an opaque error toast.
 */
export function handleSchemaMutationFailure(
  schemaApi: SchemaApi,
  failure: ApiFailure,
  retryAsMigration: () => Promise<void>
): void {
  if (schemaApi.classifyFailure(failure) === "MIGRATION_REGISTRATION_REQUIRED") {
    toast.warning(
      "Migration required",
      "This connection requires schema changes to be saved as a migration. Retrying as a migration…"
    );
    void retryAsMigration();
    return;
  }
  toast.error("Failed", failure.error.error);
}

export interface SchemaOperationChoice {
  title: string;
  message: string;
  danger?: boolean;
  migrationLabel: string;
  preview: () => Promise<void>;
  apply: () => Promise<void>;
  saveMigration: (migrationLabel: string | null) => Promise<void>;
}

/**
 * Isolated preview / apply-now / save-as-migration flow for one schema section.
 * Each section calls this once to get its own instance — a SQL-preview modal open in
 * Columns shouldn't leak into Constraints, so this is a factory, not a shared singleton.
 */
export function createSchemaMutationFlow() {
  let sqlPreview = $state<SchemaSqlPreviewResponse | null>(null);
  let sqlPreviewAction = $state<(() => Promise<void>) | null>(null);
  let sqlPreviewMigrationAction = $state<((migrationLabel: string | null) => Promise<void>) | null>(
    null
  );
  let sqlPreviewLabel = $state("");
  let sqlPreviewMigrationLabel = $state("");
  let applyingSqlPreview = $state(false);
  let savingSqlMigration = $state(false);
  let saveChangePreview = $state<SchemaSqlPreviewResponse | null>(null);
  let saveChangeSuggestedLabel = $state("");

  let schemaOperationChoice = $state<SchemaOperationChoice | null>(null);
  let schemaOperationChoiceBusy = $state<"preview" | "apply" | "migration" | null>(null);

  function mutationOptions(
    mode: SchemaMutationMode,
    migrationLabel?: string | null
  ): SchemaApplyModeRequest {
    if (mode === "migration") saveChangeSuggestedLabel = migrationLabel?.trim() ?? "";
    return {
      dry_run: mode === "preview" || mode === "migration",
      apply_mode: mode === "apply" ? "now" : undefined,
    };
  }

  function mutationSuccess(
    label: string,
    mode: SchemaMutationMode,
    response?: SchemaSqlPreviewResponse
  ): string {
    if (mode !== "migration") return label;
    return response?.migration_version
      ? `Migration saved (${response.migration_version})`
      : "Migration saved";
  }

  function warningText(item: unknown): string | null {
    if (typeof item === "string") return item;
    if (!item || typeof item !== "object") return null;
    const obj = item as Record<string, unknown>;
    if (Array.isArray(obj.reasons) && obj.reasons.every((r) => typeof r === "string")) {
      return (obj.reasons as string[]).join(" ");
    }
    if (typeof obj.message === "string") return obj.message;
    return null;
  }

  function responseWarnings(response: SchemaSqlPreviewResponse): string[] {
    const maybe = response as SchemaSqlPreviewResponse & {
      warnings?: unknown;
      health_checks?: unknown;
    };
    const warnings = Array.isArray(maybe.warnings) ? maybe.warnings : [];
    const healthChecks = Array.isArray(maybe.health_checks) ? maybe.health_checks : [];
    return [...warnings, ...healthChecks]
      .map(warningText)
      .filter((text): text is string => Boolean(text));
  }

  function hasOperationDetails(response: SchemaSqlPreviewResponse): boolean {
    return (
      responseWarnings(response).length > 0 ||
      (response.extensions_required?.length ?? 0) > 0 ||
      !!response.requires_confirmation ||
      !!response.migration_id ||
      !!response.migration_version ||
      !!response.migration_label
    );
  }

  function showSqlPreview(
    res: SchemaSqlPreviewResponse,
    label: string,
    onApply?: () => Promise<void>,
    onSaveMigration?: (migrationLabel: string | null) => Promise<void>
  ) {
    sqlPreview = res;
    sqlPreviewLabel = label;
    sqlPreviewAction = onApply ?? null;
    sqlPreviewMigrationAction = onSaveMigration ?? null;
    sqlPreviewMigrationLabel = res.migration_label ?? "";
  }

  function closeSqlPreview() {
    sqlPreview = null;
    sqlPreviewAction = null;
    sqlPreviewMigrationAction = null;
    sqlPreviewMigrationLabel = "";
  }

  function completeMutation(
    successLabel: string,
    resultLabel: string,
    mode: SchemaMutationMode,
    response: SchemaSqlPreviewResponse
  ) {
    if (mode !== "preview") {
      for (const obj of response.affected_objects) markSelfInitiatedSchemaChange(obj.name);
    }
    if (mode === "migration") {
      openSaveChangeModal(response);
      return;
    }
    if (hasOperationDetails(response)) {
      showSqlPreview(response, resultLabel);
      return;
    }
    toast.success(mutationSuccess(successLabel, mode, response));
  }

  async function applySqlPreview() {
    if (!sqlPreviewAction || applyingSqlPreview) return;
    applyingSqlPreview = true;
    try {
      await sqlPreviewAction();
      closeSqlPreview();
    } finally {
      applyingSqlPreview = false;
    }
  }

  async function saveSqlPreviewAsMigration() {
    if (!sqlPreviewMigrationAction || savingSqlMigration) return;
    savingSqlMigration = true;
    try {
      await sqlPreviewMigrationAction(sqlPreviewMigrationLabel);
      closeSqlPreview();
    } finally {
      savingSqlMigration = false;
    }
  }

  function openSaveChangeModal(response: SchemaSqlPreviewResponse) {
    saveChangePreview = response;
    if (!saveChangeSuggestedLabel) saveChangeSuggestedLabel = response.migration_label ?? "";
  }

  function closeSaveChangeModal() {
    if (savingSqlMigration) return;
    saveChangePreview = null;
    saveChangeSuggestedLabel = "";
  }

  function previewSqlText(response: SchemaSqlPreviewResponse | null): string {
    return response?.sql.join("\n\n") ?? "";
  }

  function openSchemaOperationChoice(choice: Omit<SchemaOperationChoice, "migrationLabel">) {
    schemaOperationChoice = { ...choice, migrationLabel: "" };
  }

  function closeSchemaOperationChoice() {
    if (schemaOperationChoiceBusy) return;
    schemaOperationChoice = null;
  }

  async function runSchemaOperationChoice(mode: "preview" | "apply" | "migration") {
    if (!schemaOperationChoice || schemaOperationChoiceBusy) return;
    schemaOperationChoiceBusy = mode;
    try {
      if (mode === "preview") await schemaOperationChoice.preview();
      else if (mode === "apply") await schemaOperationChoice.apply();
      else await schemaOperationChoice.saveMigration(schemaOperationChoice.migrationLabel);
      schemaOperationChoice = null;
    } finally {
      schemaOperationChoiceBusy = null;
    }
  }

  return {
    get sqlPreview() {
      return sqlPreview;
    },
    get sqlPreviewLabel() {
      return sqlPreviewLabel;
    },
    get sqlPreviewMigrationLabel() {
      return sqlPreviewMigrationLabel;
    },
    set sqlPreviewMigrationLabel(value: string) {
      sqlPreviewMigrationLabel = value;
    },
    get saveChangeModalOpen() {
      return saveChangePreview !== null;
    },
    get saveChangeSql() {
      return previewSqlText(saveChangePreview);
    },
    get saveChangeSuggestedLabel() {
      return saveChangeSuggestedLabel;
    },
    get saveChangeAffectedObjects(): SchemaAffectedObject[] {
      return saveChangePreview?.affected_objects ?? [];
    },
    get saveChangeCurrentSchemaEpoch() {
      return saveChangePreview?.current_schema_epoch ?? null;
    },
    get saveChangeClientSchemaEpoch() {
      return saveChangePreview?.client_schema_epoch ?? null;
    },
    get applyingSqlPreview() {
      return applyingSqlPreview;
    },
    get savingSqlMigration() {
      return savingSqlMigration;
    },
    get canApplyPreview() {
      return !!sqlPreviewAction;
    },
    get canSaveMigration() {
      return !!sqlPreviewMigrationAction;
    },
    get schemaOperationChoice() {
      return schemaOperationChoice;
    },
    get schemaOperationChoiceBusy() {
      return schemaOperationChoiceBusy;
    },
    responseWarnings,
    mutationOptions,
    completeMutation,
    showSqlPreview,
    closeSqlPreview,
    openSaveChangeModal,
    closeSaveChangeModal,
    applySqlPreview,
    saveSqlPreviewAsMigration,
    openSchemaOperationChoice,
    closeSchemaOperationChoice,
    runSchemaOperationChoice,
  };
}

export type SchemaMutationFlow = ReturnType<typeof createSchemaMutationFlow>;
