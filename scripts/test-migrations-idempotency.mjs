import assert from "node:assert/strict";
import { MigrationIdempotentSubmitGuard } from "../src/lib/stores/migrations/idempotency.svelte.ts";

function createGuard() {
  let index = 0;
  return new MigrationIdempotentSubmitGuard({ createKey: () => `key-${++index}` });
}

{
  const guard = createGuard();
  assert.equal(
    guard.begin("apply:m1", "attempt-1")?.idempotencyKey,
    "key-1",
    "first submit creates a key"
  );
}

{
  const guard = createGuard();
  assert.ok(guard.begin("apply:m1", "attempt-1"), "first submit is accepted");
  assert.equal(guard.begin("apply:m1", "attempt-2"), null, "duplicate submit is blocked");
}

{
  const guard = createGuard();
  const first = guard.begin("apply:m1", "attempt-1");
  assert.ok(first, "first submit is accepted before retry");
  guard.failForRetry(first);
  assert.deepEqual(
    pick(guard.begin("apply:m1", "attempt-2")),
    { idempotencyKey: "key-1", retry: true },
    "retry reuses the original idempotency key"
  );
}

{
  const guard = createGuard();
  const first = guard.begin("apply:m1", "attempt-1");
  assert.ok(first, "first submit is accepted before success");
  guard.succeed(first);
  assert.equal(
    guard.begin("apply:m1", "attempt-2")?.idempotencyKey,
    "key-2",
    "success clears the previous key"
  );
}

{
  const guard = createGuard();
  const first = guard.begin("apply:m1", "attempt-1");
  assert.ok(first, "first submit is accepted before cancel");
  guard.cancel(first);
  assert.equal(
    guard.begin("apply:m1", "attempt-2")?.idempotencyKey,
    "key-2",
    "cancel clears the previous key"
  );
}

{
  const guard = createGuard();
  assert.equal(
    guard.begin("apply:m1", "attempt-1")?.idempotencyKey,
    "key-1",
    "first scope receives first key"
  );
  assert.equal(
    guard.begin("rollback:m1", "attempt-1")?.idempotencyKey,
    "key-2",
    "new scope rotates to a new key"
  );
}

function pick(attempt) {
  assert.ok(attempt, "expected an accepted attempt");
  return { idempotencyKey: attempt.idempotencyKey, retry: attempt.retry };
}
