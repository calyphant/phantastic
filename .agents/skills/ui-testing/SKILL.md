---
name: ui-testing
description: Verify phantastic UI changes in a real browser by running the dev server, driving the flow, and checking the console. Use when asked to test the UI or confirm a visual or interaction change.
---

# UI testing

1. `pnpm dev`, note the URL (default `http://localhost:5173`).
2. The console needs the API. Use `PUBLIC_API_BASE_URL` pointing at a dev backend, or a stub; say which one you used. Without a backend you can still verify static and error states, and must say that is all you verified.
3. Drive the flow with Playwright (pre-installed Chromium, `--trace off`) or a browser MCP. Cover desktop and a narrow width, light and dark.
4. Exercise the states (C24): loading, empty, error, blocked, success. Dialogs close on Esc and overlay unless a flight runs, and then say why (C25). A menu opened inside a drawer is visible (z-order). Tab through the flow with the keyboard.
5. Read the console and network: no errors, no failed requests, no token in any URL.
6. Screenshot key states at `deviceScaleFactor: 1` for your own checking.
7. Stop every server you started. Report broken layouts, console errors and the steps to reproduce.
