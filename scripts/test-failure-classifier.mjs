import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyMigrationFailure,
  classifySchemaFailure,
  setUnknownFailureTelemetryHook,
} from '../src/lib/api/failure-classifier.ts';

function failure({ status = 400, code = 'HTTP_ERROR', error = '', detail } = {}) {
  return {
    ok: false,
    level: 'error',
    error: { code, error, detail },
    meta: { status, headers: new Headers() },
  };
}

test('migration classifier precedence: code > detail > fallback message', () => {
  const result = classifyMigrationFailure(
    failure({
      status: 409,
      code: 'STALE_SCHEMA',
      error: 'requires confirmation',
      detail: { reason: 'confirm_token missing' },
    })
  );
  assert.equal(result, 'stale_schema');
});

test('schema classifier prefers structured detail over message fallback', () => {
  const result = classifySchemaFailure(
    failure({ status: 409, code: 'HTTP_ERROR', error: 'random message', detail: { issue: 'requires confirmation' } })
  );
  assert.equal(result, 'requires_confirmation');
});

test('unknown codes fall back to invalid_request for migration request statuses', () => {
  const result = classifyMigrationFailure(
    failure({ status: 422, code: 'SOMETHING_NEW', error: 'bad payload', detail: { issue: 'bad' } })
  );
  assert.equal(result, 'invalid_request');
});

test('missing detail still supports message fallback compatibility', () => {
  const result = classifyMigrationFailure(
    failure({ status: 409, code: 'HTTP_ERROR', error: 'parent migration out of order', detail: undefined })
  );
  assert.equal(result, 'apply_order_blocked');
});

test('unknown classification emits telemetry hook', () => {
  const events = [];
  setUnknownFailureTelemetryHook((event) => events.push(event));
  const result = classifySchemaFailure(
    failure({ status: 418, code: 'TOTALLY_NEW', error: 'new backend behavior', detail: { raw: true } }),
    'schema-test'
  );
  setUnknownFailureTelemetryHook(null);
  assert.equal(result, 'unknown');
  assert.equal(events.length, 1);
  assert.equal(events[0].scope, 'schema-test');
  assert.equal(events[0].status, 418);
  assert.equal(events[0].code, 'TOTALLY_NEW');
});
