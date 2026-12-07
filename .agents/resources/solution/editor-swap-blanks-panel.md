---
name: editor-swap-blanks-panel
description: opening a second editor from the same tab (another column, Change type after Rename) shows an empty slide panel → the first editor's onClose runs after the tab already set its state to the second, and clears it
tags: panel, slide panel, PanelHost, onClose, editor swap, empty panel, open = null, schema editors
---

## Symptom

In the Structure panel, Change type and then Rename on the same column left the panel with only
its way back and no editor. On the Schema table page, choosing Edit on one column while another
column's editor was open did the same.

## Root cause

Each tab's `show(editor)` set its state first (`open = editor`) and then called `host.open(spec)`
with `onClose: () => (open = null)`. `PanelHost.#swap` sets `current` to the new spec and only
then calls the old spec's `onClose`, so the old close ran after the new editor was chosen and
cleared it. The panel kept the new spec, whose snippet rendered nothing for `open === null`.

## Fix

A tab's editors share its one content snippet, and `onClose` runs once `current` already holds
what replaced the panel. A close clears the tab's state only when the host moved to something
else: `onClose: () => { if (host?.current?.content !== panel) open = null; }`. Applied to every
tab and list that opens several editors (columns, indexes, constraints, relationships, triggers,
security, the table header, sequences, types, extensions). Regression:
`e2e/structure-panel.e2e.ts`, Change type then Rename on one column.
