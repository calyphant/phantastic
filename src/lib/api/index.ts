// src/lib/api/index.ts
/**
 * Calyphant API — Barrel Export
 *
 * Single import point for the entire API layer.
 *
 * @example
 * ```ts
 * import { login, getMe, listConnections, CalyphantError } from '$lib/api';
 * ```
 */

// ─── Client primitives ────────────────────────────────────────────────────────
export {
	CalyphantError,
	setAccessToken,
	getAccessToken,
	streamSSE,
	wsUrl
} from './client.ts';
export type { ApiErrorDetail } from './client.ts';

// ─── Auth & Account ───────────────────────────────────────────────────────────
export {
	register,
	login,
	refreshTokens,
	forgotPassword,
	resetPassword,
	getMe,
	updateMe,
	deleteMe,
	getPreferences,
	updatePreferences,
	listApiKeys,
	createApiKey,
	revokeApiKey
} from './auth.ts';
export type {
	TokenPair,
	RegisterInput,
	LoginInput,
	ResetPasswordInput,
	User,
	UserTier,
	UserPreferences,
	NotificationPreferences,
	UpdatePreferencesInput,
	ApiKey,
	ApiKeyListResponse,
	CreateApiKeyInput,
	CreatedApiKey
} from './auth.ts';

// ─── Teams & Workspaces ───────────────────────────────────────────────────────
export {
	listWorkspaces,
	createWorkspace,
	deleteWorkspace,
	listMembers,
	updateMemberRole,
	removeMember,
	leaveWorkspace,
	inviteMember,
	acceptInvite,
	createShareLink,
	listShareLinks,
	revokeShareLink
} from './teams.ts';
export type {
	WorkspaceRole,
	Workspace,
	WorkspaceListResponse,
	CreateWorkspaceInput,
	CreatedWorkspace,
	WorkspaceMember,
	MemberListResponse,
	UpdateMemberRoleInput,
	InviteMemberInput,
	InviteResponse,
	AcceptInviteResponse,
	ShareLink,
	CreateShareLinkInput,
	ShareLinkListResponse
} from './teams.ts';

// ─── Connections ──────────────────────────────────────────────────────────────
export {
	testConnection,
	createConnection,
	listConnections,
	getConnection,
	updateConnection,
	deleteConnection,
	pingConnection,
	refreshConnection
} from './connections.ts';
export type {
	CloudProvider,
	ConnectionStatus,
	ConnectionCapabilities,
	ConnectionPrivileges,
	TestConnectionInput,
	TestConnectionResponse,
	Connection,
	CreateConnectionInput,
	UpdateConnectionInput,
	ConnectionListResponse,
	PingResponse
} from './connections.ts';

// ─── Schema — Introspection & Editor ─────────────────────────────────────────
export {
	getSchemaSnapshot,
	listTables,
	getTable,
	listEnums,
	getColumnTypes,
	getIndexMethods,
	createTable,
	renameTable,
	dropTableWithParams,
	addColumn,
	alterColumn,
	dropColumn,
	createIndex,
	dropIndex,
	addForeignKey,
	addCheckConstraint,
	addUniqueConstraint,
	dropConstraint,
	createEnum,
	addEnumValue,
	renameEnumValue,
	dropEnum,
	setTableComment,
	setColumnComment
} from './schema.ts';
export type {
	ColumnInfo,
	ForeignKey,
	IndexInfo,
	TableInfo,
	EnumInfo,
	SchemaSnapshot,
	SqlPreviewResponse,
	TableSummary,
	TableListResponse,
	EnumListResponse,
	ColumnType,
	ColumnTypesResponse,
	IndexMethod,
	IndexMethodsResponse,
	ColumnDefinition,
	CreateTableInput,
	RenameTableInput,
	DropTableParams,
	AddColumnInput,
	AlterColumnInput,
	DropColumnInput,
	IndexDefinition,
	CreateIndexInput,
	DropIndexInput,
	FKAction,
	AddForeignKeyInput,
	AddCheckConstraintInput,
	AddUniqueConstraintInput,
	DropConstraintInput,
	CreateEnumInput,
	AddEnumValueInput,
	RenameEnumValueInput,
	DropEnumInput,
	SetCommentInput
} from './schema.ts';

// ─── Schema — Intelligence & Diff ────────────────────────────────────────────
export {
	diffAgainstConnection,
	diffAgainstSql,
	diffAgainstCalyph,
	exportSchema,
	exportTable,
	captureSnapshotForSchema,
	autoMigrate,
	historyDiff
} from './schema-intelligence.ts';
export type {
	DiffChange,
	DiffSource,
	DiffResponse,
	DiffAgainstConnectionInput,
	DiffAgainstSqlInput,
	DiffAgainstCalyphInput,
	SchemaExportStats,
	SchemaExportResponse,
	TableExportParams,
	TableExportResponse,
	SnapshotResponse,
	AutoMigrateInput,
	AutoMigrateCreated,
	AutoMigrateNoop,
	AutoMigrateResponse,
	HistoryDiffInput,
	HistoryDiffResponse
} from './schema-intelligence.ts';

// ─── Migrations ───────────────────────────────────────────────────────────────
export {
	listMigrations,
	getMigrationConflicts,
	createMigration,
	getMigration,
	deleteMigration,
	applyMigration,
	rollbackMigration,
	resolveConflict,
	applyAllMigrations,
	exportMigration
} from './migrations.ts';
export type {
	MigrationGeneratedBy,
	Migration,
	ListMigrationsParams,
	ConflictResolutionStrategy,
	MigrationConflict,
	ConflictsResponse,
	CreateMigrationInput,
	ApplyMigrationInput,
	ResolveConflictInput,
	ApplyAllInput,
	MigrationExportResponse
} from './migrations.ts';

// ─── Query Editor ─────────────────────────────────────────────────────────────
export {
	executeQuery,
	streamQuery,
	cancelQuery,
	explainQuery,
	describeQuery,
	getQueryHistory,
	clearQueryHistory,
	listSavedQueries,
	saveQuery,
	deleteSavedQuery
} from './query.ts';
export type {
	ExecuteQueryInput,
	QueryResult,
	StreamQueryInput,
	StreamMeta,
	StreamChunk,
	StreamDone,
	StreamError,
	StreamEvent,
	CancelQueryInput,
	CancelQueryResponse,
	ExplainQueryInput,
	ExplainResponse,
	ColumnKind,
	ColumnMeta,
	DescribeResponse,
	QueryHistoryItem,
	QueryHistoryResponse,
	SavedQuery,
	SavedQueryListResponse,
	SaveQueryInput,
	SaveQueryResponse
} from './query.ts';

// ─── Tables (Spreadsheet Editor) ─────────────────────────────────────────────
export {
	listTablesMeta,
	queryRows,
	streamTable,
	insertRow,
	updateRow,
	deleteRow,
	bulkDeleteRows,
	bulkUpdateRows,
	undoRowUpdate,
	detectPrimaryKey,
	claimRowLock,
	renewRowLock,
	releaseRowLock,
	listRowLocks,
	parseImport,
	executeImport,
	listExcelSheets,
	getTableCsvExportUrl,
	getTableJsonExportUrl
} from './tables.ts';
export type {
	TableMeta,
	TableMetaListResponse,
	FilterOperator,
	RowFilter,
	RowSort,
	QueryRowsInput,
	QueryRowsResponse,
	TableStreamChunk,
	TableStreamDone,
	TableStreamEvent,
	InsertRowInput,
	UpdateRowInput,
	DeleteRowPhase1Response,
	DeleteRowPhase2Response,
	DeleteRowResponse,
	BulkDeleteInput,
	BulkDeletePhase1Response,
	BulkDeletePhase2Response,
	BulkDeleteResponse,
	BulkUpdateRow,
	BulkUpdateInput,
	BulkUpdatePreviewItem,
	BulkUpdatePreviewSummary,
	BulkUpdatePhase1Response,
	BulkUpdatePhase2Response,
	BulkUpdateResponse,
	UndoRowResponse,
	PkDetectResponse,
	LockHolder,
	ClaimLockResponse,
	RenewLockResponse,
	ReleaseLockResponse,
	ActiveLock,
	ActiveLocksResponse,
	ImportFormat,
	ColumnMapping,
	ParseImportInput,
	ParseImportResponse,
	ExecuteImportInput,
	ImportResult,
	ImportConflictStrategy
} from './tables.ts';

// ─── Backups ──────────────────────────────────────────────────────────────────
export {
	listBackups,
	createBackup,
	getBackupDownloadUrl,
	restoreBackupPhase1,
	restoreBackupPhase2,
	diffBackups,
	deleteBackup,
	upsertBackupSchedule,
	getBackupSchedule,
	deleteBackupSchedule
} from './backups.ts';
export type {
	BackupFormat,
	BackupStatus,
	Backup,
	BackupListResponse,
	CreateBackupInput,
	CreatedBackupResponse,
	BackupDownloadResponse,
	RestoreStrategy,
	ConflictReport,
	RestorePhase1Response,
	RestorePhase2Input,
	RestorePhase2Response,
	DiffBackupsInput,
	BackupSchedule,
	CreateScheduleInput,
	CreatedScheduleResponse
} from './backups.ts';

// ─── Monitoring ───────────────────────────────────────────────────────────────
export {
	getMonitoringOverview,
	getTableStats,
	getIndexStats,
	getSlowQueries,
	getActiveLocks,
	getConnectionPoolStats,
	getCacheStats,
	getBloatStats,
	getIndexRecommendationsWithParams,
	applyIndexRecommendation
} from './monitoring.ts';
export type {
	MonitoringResult,
	MonitoringOverview,
	TableSizeStat,
	TablesMonitoringResponse,
	IndexStat,
	IndexStatsResponse,
	SlowQuery,
	SlowQueriesResponse,
	LockInfo,
	LocksResponse,
	ConnectionPoolStats,
	CacheStats,
	BloatEntry,
	BloatResponse,
	RecommendationImpact,
	IndexRecommendation,
	RecommendationsResponse,
	ApplyRecommendationInput,
	ApplyRecommendationResponse
} from './monitoring.ts';

// ─── Extensions ───────────────────────────────────────────────────────────────
export {
	listExtensions,
	listInstalledExtensions,
	getExtension,
	enableExtension,
	disableExtension
} from './extensions.ts';
export type {
	ExtensionCategory,
	Extension,
	ExtensionListResponse,
	InstalledExtensionsResponse,
	EnableExtensionInput,
	DisableExtensionInput,
	DisableExtensionResponse
} from './extensions.ts';

// ─── AI Assistant ─────────────────────────────────────────────────────────────
export {
	getAiQuota,
	naturalLanguageToSql,
	explainSql,
	optimizeSql
} from './ai.ts';
export type {
	AiQuota,
	NlToSqlInput,
	NlToSqlResponse,
	ExplainSqlInput,
	ExplainSqlResponse,
	OptimizeSqlInput,
	OptimizeSqlSuggestions,
	OptimizeSqlResponse
} from './ai.ts';

// ─── Billing ──────────────────────────────────────────────────────────────────
export {
	listPlans,
	getSubscription,
	initiateCheckout,
	listInvoices,
	getBillingLimits
} from './billing.ts';
export type {
	BillingCurrency,
	BillingTier,
	CurrencyPrice,
	PlanLimits,
	Plan,
	PlansResponse,
	CheckoutInput,
	CheckoutResponse,
	Invoice,
	InvoiceStatus,
	InvoicesResponse,
	BillingLimitsResponse
} from './billing.ts';

// ─── Notifications ────────────────────────────────────────────────────────────
export {
	listNotifications,
	getUnreadCount,
	markNotificationRead,
	markAllNotificationsRead,
	deleteNotification
} from './notifications.ts';
export type {
	NotificationKind,
	Notification,
	NotificationsParams,
	UnreadCountResponse,
	MarkReadResponse,
	MarkAllReadResponse
} from './notifications.ts';

// ─── Realtime ─────────────────────────────────────────────────────────────────
export { WorkspaceRealtime } from './realtime.ts';
export type {
	WorkspaceEvent,
	WorkspaceEventKind,
	SchemaChangeKind,
	SchemaChangedEvent,
	MigrationAppliedEvent,
	MigrationRolledBackEvent,
	MigrationFailedEvent,
	MemberJoinedEvent,
	MemberLeftEvent,
	WorkspaceDeletedEvent,
	RowLockClaimedEvent,
	RowLockReleasedEvent
} from './realtime.ts';
