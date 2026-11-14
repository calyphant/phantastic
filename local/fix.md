# svelte-check errors

`pnpm run check` — 101 errors, 1 warning, 30 files with problems.

## Non-route files

### src/lib/utils/schema-lifecycle.ts
- 1:15 Module `"$lib/api"` has no exported member `ApplyLeaseState`.
- 1:32 Module `"$lib/api"` has no exported member `SignalEvent`.

### src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/shared.ts
- 71:61 Conversion of type `RequiresVerificationDetail | BillingStructuredErrorDetail | DomainErrorDetail | StructuredApiErrorDetail` to type `Record<string, unknown>` may be a mistake because neither type sufficiently overlaps with the other. If this was intentional, convert the expression to `unknown` first.
  - Type `StructuredApiErrorDetail` is not comparable to type `Record<string, unknown>`. Index signature for type `string` is missing in type `StructuredApiErrorDetail`.

### src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/migrations/shared.ts
- 105:61 Same `Record<string, unknown>` conversion issue as above.

### src/lib/components/PendingChangeBanners.svelte
- 2:17 Module `"$lib/api"` has no exported member `PendingSchemaChange`.
- 94:13 Parameter `object` implicitly has an `any` type.
- 102:16 Parameter `item` implicitly has an `any` type.

### src/lib/components/SchemaChangeStatePanel.svelte
- 3:5 Module `"$lib/api"` has no exported member `hasRenderableSchemaChangeState`.
- 4:5 Module `"$lib/api"` has no exported member `isReviewRequiredSchemaChange`.
- 5:5 `"$lib/api"` has no exported member named `normalizeSchemaChangeResponse`. Did you mean `AiSchemaChangeResponse`?
- 6:10 Module `"$lib/api"` has no exported member `CanonicalSchemaChangeResult`.
- 7:10 Module `"$lib/api"` has no exported member `VisualMigrationContractResponse`.

## Routes

### src/routes/(app)/onboarding/+page.svelte
- 65:58 Argument of type `string` is not assignable to parameter of type `TeamsCreateWorkspaceRequest`.
- 90:11 Type `string | null` is not assignable to type `string | undefined`.

### src/routes/(app)/settings/api-keys/+page.svelte
- 56:42 Property `listApiKeys` does not exist on type `UsersApi`.
- 106:42 Property `revokeApiKey` does not exist on type `UsersApi`.

### src/routes/(app)/settings/preferences/+page.svelte
- 68:59 Argument of type `Prefs` is not assignable to parameter of type `UserPatchPreferencesRequest`. Property `updates` is missing in type `Prefs`.

### src/routes/(app)/settings/profile/+page.svelte
- 26:13 Parameter `p` implicitly has an `any` type.
- 56:8 Property `me` does not exist on type `UsersApi`.
- 57:14 Parameter `result` implicitly has an `any` type.
- 113:42 Property `updateMe` does not exist on type `UsersApi`.
- 131:42 Expected 1-2 arguments, but got 0.

### src/routes/(app)/w/[workspaceSlug]/connections/+page.svelte
- 132:29 Cannot find name `Connection`.
- 291:50 Argument of type `string | null` is not assignable to parameter of type `string`.

### src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/ai/+page.svelte
- 63:14 Property `status` does not exist on type `{ ai: AiApi; }`.
- 64:14 Property `quota` does not exist on type `{ ai: AiApi; }`.
- 102:33 Property `generateSqlStream` does not exist on type `{ ai: AiApi; }`.
- 107:19 Parameter `ev` implicitly has an `any` type.
- 161:33 Property `explainStream` does not exist on type `{ ai: AiApi; }`.
- 165:19 Parameter `ev` implicitly has an `any` type.

### src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/ai/quota/+page.svelte
- 7:17 `"$lib/api"` has no exported member named `Connection`. Did you mean `ConnectionApi`?
- 42:16 Property `quota` does not exist on type `{ ai: AiApi; }`.
- 43:16 Property `status` does not exist on type `{ ai: AiApi; }`.

### src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/backups/+page.svelte
- 10:17 Module `"$lib/api"` has no exported member `BackupRecord`.
- 10:31 `"$lib/api"` has no exported member named `Connection`. Did you mean `ConnectionApi`?
- 63:44 Property `list` does not exist on type `BackupsApi`.
- 106:44 Property `create` does not exist on type `BackupsApi`.
- 121:41 Property `classifyFailure` does not exist on type `BackupsApi`.

### src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/backups/[backupId]/+page.svelte
- 10:17 Module `"$lib/api"` has no exported member `BackupRecord`.
- 10:31 `"$lib/api"` has no exported member named `BackupRestorePhase1Result`. Did you mean `BackupsRestorePhaseOneResult`?
- 10:58 `"$lib/api"` has no exported member named `BackupRestorePhase2Result`. Did you mean `BackupsRestorePhaseOneResult`?
- 10:85 `"$lib/api"` has no exported member named `Connection`. Did you mean `ConnectionApi`?
- 68:44 Property `list` does not exist on type `BackupsApi`.
- 70:53 Parameter `b` implicitly has an `any` type.
- 94:44 Property `restore` does not exist on type `BackupsApi`.
- 126:44 Property `restore` does not exist on type `BackupsApi`.
- 156:46 Property `restoreStatus` does not exist on type `BackupsApi`.
- 207:44 Property `download` does not exist on type `BackupsApi`.
- 270:29 `c` is of type `unknown`.
- 278:29 `c` is of type `unknown`.
- 346:14 `conflictCount` is of type `unknown`.
- 593:32 `report` is of type `unknown`.
- 595:86 `report` is of type `unknown`.
- 596:32 `report` is of type `unknown`.

### src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/backups/[backupId]/diff/+page.svelte
- 9:17 Module `"$lib/api"` has no exported member `BackupRecord`.
- 9:49 `"$lib/api"` has no exported member named `Connection`. Did you mean `ConnectionApi`?
- 117:44 Property `list` does not exist on type `BackupsApi`.
- 122:11 Parameter `b` implicitly has an `any` type.
- 145:44 Property `diff` does not exist on type `BackupsApi`.

### src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/backups/schedule/+page.svelte
- 9:17 Module `"$lib/api"` has no exported member `BackupSchedule`.
- 9:33 `"$lib/api"` has no exported member named `Connection`. Did you mean `ConnectionApi`?
- 204:44 Property `schedule` does not exist on type `BackupsApi`.

### src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/extensions/+page.svelte
- 156:11 This comparison appears to be unintentional because the types `ExtensionFailureType` and `"requires_superuser"` have no overlap.
- 158:18 This comparison appears to be unintentional because the types `ExtensionFailureType` and `"not_available"` have no overlap.
- 184:11 This comparison appears to be unintentional because the types `ExtensionFailureType` and `"dependent_objects"` have no overlap.
- 187:18 This comparison appears to be unintentional because the types `ExtensionFailureType` and `"requires_superuser"` have no overlap.

### src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/queries/+page.svelte
- 13:5 `"$lib/api"` has no exported member named `Connection`. Did you mean `ConnectionApi`?
- 237:52 Property `rows` does not exist on type `never`.
- 238:35 Property `rows` does not exist on type `never`.
- 239:47 Property `done` does not exist on type `never`.
- 1214:62 Argument of type `number | null` is not assignable to parameter of type `number`.

### src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/tables/[tableName]/import/+page.svelte
- 261:9 Type `Record<string, unknown>[]` is not assignable to type `TableRow[]`. `string` index signatures are incompatible: `unknown` is not assignable to `TableCellValue`.

### src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/tables/[tableName]/schema/policies/+page.svelte
- **[WARNING]** 1760:3 Unused CSS selector `.btn--secondary`.

### src/routes/(app)/w/[workspaceSlug]/connections/new/+page.svelte
- 187:74 Property `capabilities` does not exist on type `never`.
- 194:74 Property `capabilities` does not exist on type `never`.
- 201:74 Property `pg_version` does not exist on type `never`.

### src/routes/admin/audit/+page.svelte
- 33:42 Property `audit` does not exist on type `AdminApi`.

### src/routes/admin/dashboard/+page.svelte
- 40:42 Property `stats` does not exist on type `AdminApi`.

### src/routes/admin/extensions/+page.svelte
- 5:17 Module `"$lib/api"` has no exported member `AdminExtensionsRecalculateResponse`.
- 178:42 Property `stats` does not exist on type `AdminApi`.
- 196:42 Property `recalculateExtensionsCatalogue` does not exist on type `AdminApi`. Did you mean `recalculateExtensions`?

### src/routes/admin/flags/+page.svelte
- 50:42 Property `setFlag` does not exist on type `AdminApi`.
- 73:42 Property `removeFlag` does not exist on type `AdminApi`.

### src/routes/admin/monitoring/+page.svelte
- 55:42 Property `stats` does not exist on type `AdminApi`.
- 66:43 Property `readiness` does not exist on type `SystemApi`. Did you mean `getReadiness`?
- 75:42 Property `diagnosticsOverview` does not exist on type `AdminApi`.

### src/routes/admin/monitoring/diagnostics/+page.svelte
- 96:42 Property `diagnosticsOverview` does not exist on type `AdminApi`.
- 110:43 Property `validateDiagnosticsCheckId` does not exist on type `AdminApi`.
- 119:42 Property `diagnosticsCheck` does not exist on type `AdminApi`. Did you mean `runDiagnosticCheck`?
- 146:43 Property `validateDiagnosticsCheckId` does not exist on type `AdminApi`.
- 153:42 Property `diagnosticsCheck` does not exist on type `AdminApi`. Did you mean `runDiagnosticCheck`?

### src/routes/admin/users/+page.svelte
- 5:17 Module `"$lib/api"` has no exported member `Tier`.
- 44:42 Property `users` does not exist on type `AdminApi`.

### src/routes/admin/users/[userId]/+page.svelte
- 7:17 Module `"$lib/api"` has no exported member `Tier`.
- 54:42 Property `user` does not exist on type `AdminApi`.
- 79:42 Property `setTier` does not exist on type `AdminApi`.
- 98:42 Property `ban` does not exist on type `AdminApi`.
- 115:42 Property `verify` does not exist on type `AdminApi`.
- 128:12 Element implicitly has an `any` type because expression of type `Tier` can't be used to index type `{ explorer: string; builder: string; team: string; mega_team: string; enterprise: string; }`.
- 132:12 Same as above.
- 142:12 Same as above.

### src/routes/share/[token]/+page.svelte
- 39:11 Type `null` is not assignable to type `string`.

## Pattern

Most errors stem from `$lib/api` ([src/lib/api/types.ts](../src/lib/api/types.ts)) being out of sync with what pages call: missing exported types (`Connection`, `Tier`, `BackupRecord`, `BackupSchedule`, ...) and missing/renamed methods on `AdminApi`, `BackupsApi`, `AiApi`, `UsersApi`, `SystemApi`. Need to determine whether the generated client is stale (regenerate) or pages reference a renamed/removed surface (update call sites).
