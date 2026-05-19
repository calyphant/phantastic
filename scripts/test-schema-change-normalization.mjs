import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  decodeConflictReportContract,
  decodeMigrationActionContract,
  decodeSchemaMutationContract,
  extractConfirmationChallenge,
  extractEpochState,
} from '../src/lib/api/schema-change.ts';
import {
  canonicalStatusPayload,
  confirmationVariantPayload,
  epochVariantPayload,
  malformedPayloads,
  snakeCaseAliasPayloads,
} from '../src/lib/api/__tests__/fixtures/schema-change-fixtures.ts';

test('normalizers accept canonical hyphenated statuses', () => {
  const decoded = decodeSchemaMutationContract(canonicalStatusPayload);
  assert.ok(decoded);
  assert.equal(decoded.status, 'needs-review');
});

test('normalizers map rollout snake_case aliases to canonical statuses', () => {
  const statuses = snakeCaseAliasPayloads.map((payload) => decodeSchemaMutationContract(payload)?.status);
  assert.deepEqual(statuses, ['needs-review', 'dependency-missing', 'refresh-needed']);
});

test('normalizers reject malformed and partial schema-change payloads', () => {
  assert.equal(decodeSchemaMutationContract(malformedPayloads.missingStatus), null);
  assert.equal(decodeSchemaMutationContract(malformedPayloads.unknownStatus), null);
});

test('confirmation and epoch payload variants keep required fields stable', () => {
  const confirmation = extractConfirmationChallenge(confirmationVariantPayload);
  assert.equal(confirmation?.required, true);
  assert.equal(confirmation?.token, 'token-nested');
  const decodedEpoch = decodeMigrationActionContract(epochVariantPayload);
  assert.equal(decodedEpoch?.schema_epoch, 12);
  assert.equal(extractEpochState(epochVariantPayload)?.current_schema_epoch, 13);
});

test('drift fails fast for unknown statuses and missing conflict identifiers', () => {
  assert.equal(decodeSchemaMutationContract(malformedPayloads.unknownStatus), null);
  const decodedConflict = decodeConflictReportContract(malformedPayloads.missingCoreConflictIdentifiers);
  assert.ok(decodedConflict);
  assert.equal(decodedConflict.conflicts.length, 0);
});

test('engine/schema routes schema mutations through requestSchemaMutation normalization', () => {
  const file = fs.readFileSync(new URL('../src/lib/api/engine/schema.ts', import.meta.url), 'utf8');
  assert.match(file, /decodeSchemaMutationContract\(result\.data\)/);
  assert.match(file, /createTable\([\s\S]*?return this\.requestSchemaMutation\(/);
});

test('engine/migrations routes action and conflict endpoints through normalizers', () => {
  const file = fs.readFileSync(new URL('../src/lib/api/engine/migrations.ts', import.meta.url), 'utf8');
  assert.match(file, /decodeMigrationActionContract\(result\.data\)/);
  assert.match(file, /decodeConflictReportContract\(result\.data\)/);
  assert.ok(file.includes('return this.requestDecodedMutation<T>(`/migrations/${pathPart(connectionId)}/${pathPart(migrationId)}/apply`'));
  assert.ok(file.includes('return this.requestDecodedMutation<MigrationApplyAllResult>(`/migrations/${pathPart(connectionId)}/apply-all`'));
  assert.ok(file.includes('return this.requestDecodedConflicts(`/migrations/${pathPart(connectionId)}/conflicts`)'));
});
