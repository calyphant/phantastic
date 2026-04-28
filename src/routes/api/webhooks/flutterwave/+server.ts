import type { RequestHandler } from './$types';
import { error, json } from '@sveltejs/kit';
import { apiCall } from '$lib/api/transport';

/**
 * Flutterwave webhook receiver.
 *
 * Verifies the webhook signature using the shared secret hash,
 * then forwards the event to the backend billing webhook handler.
 *
 * Flutterwave sends a `verif-hash` header that must match
 * our FLUTTERWAVE_SECRET_HASH environment variable.
 */
export const POST: RequestHandler = async ({ request, fetch }) => {
  const secretHash = process.env.FLUTTERWAVE_SECRET_HASH ?? '';

  // ── 1. Verify signature ────────────────────────────────────────
  const signature = request.headers.get('verif-hash');

  if (!secretHash || !signature || signature !== secretHash) {
    error(401, 'Invalid webhook signature');
  }

  // ── 2. Parse payload ───────────────────────────────────────────
  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    error(400, 'Invalid JSON payload');
  }

  // ── 3. Forward to backend ──────────────────────────────────────
  // The backend handles plan upgrades, notifications, and email delivery.
  const result = await apiCall('/billing/webhook', {
    method: 'POST',
    body: payload as Record<string, unknown>,
    fetchImpl: fetch,
  });

  if (!result.ok) {
    console.error('[webhook/flutterwave] Backend rejected webhook:', result.error);
    // Return 200 anyway to prevent Flutterwave from retrying indefinitely.
  }

  return json({ status: 'received' });
};
