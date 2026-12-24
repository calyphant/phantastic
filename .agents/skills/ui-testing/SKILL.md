---
name: ui-testing
description: Verify console UI changes in a real browser by running the dev server, driving the flow and checking the console. Use when asked to test the UI or confirm a visual or interaction change.
---

# UI testing

1. `pnpm dev`, note the URL (default `http://localhost:5173`).
2. The console needs the API. Set `VITE_API_URL` in `.env` to a dev backend, or run a stub, and say which one you used. Without a backend you can verify only static and error states, and you must say that is all you verified.
3. Drive the flow with Playwright (pre-installed Chromium via `PW_CHROMIUM_PATH`, `--trace off`) or a browser MCP. Cover a 14-inch laptop desktop width (`1280×800` or `1440×900`, confirming primary content sits above the fold) and a narrow width, in light and dark.
4. Exercise the states (C24): loading, empty, error, blocked, success. Dialogs close on Esc and overlay unless a flight runs, and then say why (C25). A menu opened inside a drawer is visible. Reload after changing tabs or filters to confirm URL state persists. Tab through the flow with the keyboard.
5. Stress-test layout and interaction: try worst-case data (long identifiers/emails, 1-char values, huge counts, empty lists, long labels), check for layout shift on slow load and after interaction, and interrupt transitions halfway to confirm nothing jumps, restarts, or drops clicks.
6. Read the console and network: no errors, no failed requests, no token in any URL.
7. Screenshot key states at `deviceScaleFactor: 1` for your own checking.
8. Stop every server you started. Report broken layouts, console errors and the steps to reproduce.
