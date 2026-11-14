# Lens: auth and privacy

Rules: C5 to C11, D1, D2. Skill: `auth-session`.

Check:
- Which token scope does each changed call send, and what does its route require? A refresh retry must use the minted token.
- 401 detail handling: expired refreshes once, revoked goes to re-login with no loop.
- Staff API routes: platform role enforced by the API; UI gating is only a courtesy.
- New `document.cookie`, `localStorage`, `sessionStorage` or URL carrying a token or key: C8, C10.
- Logs, `console.*`, error messages and Sentry breadcrumbs: no tokens, no connection strings, no SQL text, no row data (C8, C9).
- API keys are shown once at creation and never re-fetched into state.
- Login and recovery flows use one message for every failure cause (C11).

Do not flag: reading the existing cookies where the current session code already does (known gap in C10), unless the change widens it.
