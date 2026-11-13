# Lens: UI, accessibility and performance

Rules: C24 to C29, F9. Skills: `design-system`, `performance-a11y`.

Check:
- Loading, empty, error, blocked and success are all rendered (C24).
- Dialogs trap and restore focus, close on Esc, and explain why they cannot close during a flight (C25).
- A portaled menu stacks above the surface it opens from; z values use the `--z-*` scale.
- Raw timestamps, raw hex colours, new UI libraries (C26, C27).
- Unbounded lists or tables; heavy libraries imported into a layout (C28, D5).
- Icon-only buttons without a label; colour-only state; hover-only information (C29).
- Dark mode: check the token, not a hardcoded light colour.
- Native `datetime-local` cleared to null and reselected (see archive).
