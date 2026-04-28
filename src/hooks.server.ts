// src/hooks.server.ts
import * as Sentry from '@sentry/sveltekit';
import { sequence } from '@sveltejs/kit/hooks';

const dsn = import.meta.env.PUBLIC_SENTRY_DSN;

// Only init Sentry if a DSN is actually configured.
// An undefined/empty DSN throws in some Sentry versions and
// will 500 every server-side request.
if (dsn) {
	Sentry.init({
		dsn,
		environment: import.meta.env.PUBLIC_APP_ENV ?? 'development',
		tracesSampleRate: 0.1,
		enabled: import.meta.env.PUBLIC_APP_ENV === 'production',
	});
}

export const handle = sequence(Sentry.sentryHandle());
export const handleError = Sentry.handleErrorWithSentry();
