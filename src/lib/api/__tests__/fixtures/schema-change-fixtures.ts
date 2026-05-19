export const canonicalStatusPayload = {
  status: 'needs-review',
  migration_id: 'mig-123',
  migration_version: '202605190101',
  sql: ['ALTER TABLE users ADD COLUMN foo text;'],
};

export const snakeCaseAliasPayloads = [
  { status: 'needs_review', migration_id: 'mig-alias-1' },
  { status: 'dependency_missing', migration_id: 'mig-alias-2' },
  { status: 'refresh_needed', migration_id: 'mig-alias-3' },
];

export const malformedPayloads = {
  missingStatus: { migration_id: 'mig-no-status' },
  unknownStatus: { status: 'unknown_status', migration_id: 'mig-unknown' },
  missingCoreConflictIdentifiers: {
    pending_count: 1,
    conflicted_count: 1,
    has_divergent_heads: false,
    conflicts: [
      {
        migration_id: 'mig-1',
      },
    ],
  },
};

export const confirmationVariantPayload = {
  status: 'blocked',
  requires_confirmation: true,
  confirm_token: 'token-top-level',
  confirmation: {
    required: true,
    token: 'token-nested',
    message: 'Confirm required before apply',
    required_phrase: 'APPLY NOW',
  },
};

export const epochVariantPayload = {
  status: 'pending',
  migration_id: 'mig-epoch',
  schema_epoch: 12,
  current_schema_epoch: 13,
  client_schema_epoch: 10,
  object_schema_epochs: [
    {
      schema_name: 'public',
      object_type: 'table',
      object_name: 'users',
      table_name: 'users',
      epoch: 7,
    },
  ],
};
