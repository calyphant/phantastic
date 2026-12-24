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
- Operational-UI slop (visual, structural, conceptual): glassmorphism, decorative gradients/glow, pulsing dots, coloured left-border accents, `Sparkles` icon, dashboard hero chrome, fake KPI grids, non-exception badges, multiple filled primary buttons per view, nested modals, hover bounce/scale, or decorative numbering (`01`/`02`) and eyebrows.
- Layout and spacing: arbitrary pixel spacing off the Tailwind ladder, double-padded shells inside `AppShell`, nested bordered cards where whitespace suffices, or side-by-side panes missing `min-w-0` or narrow-width collapse.
- Copy and state hygiene: duplicate facts, leaked backend jargon, all-caps headings/labels, `·` or `|` separator chains, `"X, not Y"` phrasing, chained skeletons or empty-state flash during load, tabs/filters missing from the URL, sibling pages missed by a shared fix, or dead plumbing left after UI removal.
- Redesign parity: when reshaping an existing view, confirm no existing links, fields, handlers, or headings were silently dropped.
- Resilient text and forms: clipped labels, non-wrapping chip groups without `+n`, bare counts without context, field errors that linger after fixing or clear input on failure, IME-unsafe `Enter` handlers.
- Motion and stability: pointless motion on shortcuts or grouped tooltips, layout shift or font-weight change on load/hover/selection, mid-flight cancel corrupting state or focus.
- Stale inline lint or rule disables that no longer match a finding.
- Native `datetime-local` cleared to null and reselected (see archive).
