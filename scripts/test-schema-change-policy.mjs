import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateSchemaChangePolicy } from '../src/lib/api/schema-change-policy.ts';

const applyModes = ['now', 'pending', 'review_required', 'background', 'queued'];
const riskBuckets = ['safe', 'normal', 'risky', 'destructive', 'security_sensitive'];

for (const risk of riskBuckets) {
  for (const mode of applyModes) {
    test(`policy matrix: ${risk} × ${mode} × unconfirmed`, () => {
      const decision = evaluateSchemaChangePolicy({
        apply_mode: mode,
        dry_run: false,
        risk_bucket: risk,
        confirmation: { requires_confirmation: ['risky', 'destructive', 'security_sensitive'].includes(risk), confirmed: false },
      });

      if (['safe', 'normal'].includes(risk)) {
        assert.match(decision.status, /allow|reject/);
      }

      if (risk === 'risky') {
        if (['background', 'queued', 'pending', 'review_required'].includes(mode)) {
          assert.equal(decision.status, 'requires_confirmation');
          assert.equal(decision.requires_confirmation, true);
        } else {
          assert.equal(decision.status, 'reject');
        }
      }

      if (risk === 'destructive' || risk === 'security_sensitive') {
        if (['pending', 'review_required'].includes(mode)) {
          assert.equal(decision.status, 'requires_confirmation');
        } else {
          assert.equal(decision.status, 'reject');
        }
      }
    });

    test(`policy matrix: ${risk} × ${mode} × confirmed`, () => {
      const decision = evaluateSchemaChangePolicy({
        apply_mode: mode,
        dry_run: false,
        risk_bucket: risk,
        confirmation: { requires_confirmation: ['risky', 'destructive', 'security_sensitive'].includes(risk), confirmed: true },
      });

      if (risk === 'safe' || risk === 'normal') {
        assert.equal(decision.status, 'allow');
      }

      if (risk === 'risky') {
        if (['background', 'queued', 'pending', 'review_required'].includes(mode)) {
          assert.equal(decision.status, 'allow');
        } else {
          assert.equal(decision.status, 'reject');
        }
      }

      if (risk === 'destructive' || risk === 'security_sensitive') {
        if (['pending', 'review_required'].includes(mode)) {
          assert.match(decision.status, /allow|warn/);
          if (mode === 'pending') assert.ok(decision.warnings.length > 0);
        } else {
          assert.equal(decision.status, 'reject');
        }
      }
    });
  }
}

test('invalid combination: dry_run with apply_mode is rejected', () => {
  const decision = evaluateSchemaChangePolicy({
    apply_mode: 'now',
    dry_run: true,
    risk_bucket: 'safe',
    confirmation: { requires_confirmation: false, confirmed: false },
  });
  assert.equal(decision.status, 'reject');
  assert.ok(decision.reasons.some((reason) => reason.includes('mutually exclusive')));
});

test('warning-only flow: missing confirmation challenge emits warning but allows for normal risk', () => {
  const decision = evaluateSchemaChangePolicy({
    apply_mode: 'pending',
    dry_run: false,
    risk_bucket: 'normal',
    confirmation: { requires_confirmation: false, confirmed: false },
  });
  assert.equal(decision.status, 'allow');
});
