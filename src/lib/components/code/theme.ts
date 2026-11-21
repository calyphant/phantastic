import { HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import { EditorView } from "@codemirror/view";
import { tags } from "@lezer/highlight";

// CodeMirror styled from the colour tokens in `layout.css`, so the editor follows the light and
// dark themes without a second theme to switch. Syntax colours are a token mixed toward the text
// colour: the raw state colours are too light to read as text on the light theme, and the mix
// moves toward readable in both themes.
const ink = (token: string) => `color-mix(in oklab, var(${token}) 55%, var(--text-primary))`;

const theme = EditorView.theme({
  "&": {
    backgroundColor: "var(--surface)",
    color: "var(--text-primary)",
    border: "1px solid var(--border)",
    borderRadius: "var(--radius-md, 0.375rem)",
    fontSize: "0.875rem",
  },
  "&.cm-focused": { outline: "2px solid var(--ring)", outlineOffset: "1px" },
  ".cm-scroller": { fontFamily: "var(--font-mono)", lineHeight: "1.5" },
  ".cm-content": { caretColor: "var(--text-primary)", padding: "0.5rem 0" },
  ".cm-gutters": {
    backgroundColor: "var(--surface-subtle)",
    color: "var(--text-secondary)",
    borderRight: "1px solid var(--border)",
  },
  ".cm-activeLine, .cm-activeLineGutter": { backgroundColor: "var(--surface-subtle)" },
  "&.cm-focused .cm-selectionBackground, .cm-selectionBackground, ::selection": {
    backgroundColor: "var(--brand-subtle)",
  },
  ".cm-cursor": { borderLeftColor: "var(--text-primary)" },
  ".cm-placeholder": { color: "var(--text-secondary)" },
  ".cm-tooltip": {
    backgroundColor: "var(--popover)",
    color: "var(--popover-foreground)",
    border: "1px solid var(--border)",
  },
  ".cm-tooltip-autocomplete > ul > li[aria-selected]": {
    backgroundColor: "var(--accent)",
    color: "var(--accent-foreground)",
  },
});

const highlight = HighlightStyle.define([
  {
    tag: [tags.keyword, tags.operatorKeyword, tags.modifier],
    color: ink("--brand"),
    fontWeight: "600",
  },
  { tag: [tags.string, tags.special(tags.string)], color: ink("--success") },
  { tag: [tags.number, tags.bool, tags.null], color: ink("--warning") },
  { tag: [tags.typeName, tags.standard(tags.name)], color: ink("--dv-index") },
  { tag: [tags.propertyName, tags.special(tags.name)], color: ink("--dv-column") },
  {
    tag: [tags.comment, tags.lineComment, tags.blockComment],
    color: "var(--text-secondary)",
    fontStyle: "italic",
  },
  { tag: tags.invalid, color: "var(--error)" },
]);

export const tokenTheme = [theme, syntaxHighlighting(highlight)];

/** A read-only view is still reachable from the keyboard, to read and select. */
export const readOnlyAttributes = (label: string) =>
  EditorView.contentAttributes.of({ "aria-label": label, "aria-readonly": "true", tabindex: "0" });
