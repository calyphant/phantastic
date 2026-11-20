/**
 * A key for one submission of a retriable request (C49). Make it once per intent and pass the same
 * key again when that same intent is retried; a new intent gets a new key.
 */
export const newIdempotencyKey = (): string => crypto.randomUUID();
