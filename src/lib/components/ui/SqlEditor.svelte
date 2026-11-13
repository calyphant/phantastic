<!-- src/lib/components/ui/SqlEditor.svelte -->
<!-- CodeMirror 6 SQL editor. Wraps @codemirror/lang-sql for syntax highlighting +
     keyword/table autocomplete; the shell (gutter, run shortcut) mirrors the plain
     textarea it replaces so callers don't need to change their layout. -->
<script lang="ts">
  import { onMount, onDestroy } from "svelte";
  import { EditorState, Compartment, Prec } from "@codemirror/state";
  import { EditorView, keymap, lineNumbers, highlightActiveLine, highlightActiveLineGutter, placeholder as placeholderExt } from "@codemirror/view";
  import { defaultKeymap, historyKeymap, history, indentWithTab } from "@codemirror/commands";
  import { sql as sqlLang, PostgreSQL } from "@codemirror/lang-sql";
  import { syntaxHighlighting, defaultHighlightStyle, bracketMatching, indentOnInput } from "@codemirror/language";
  import { closeBrackets, closeBracketsKeymap, autocompletion, completionKeymap } from "@codemirror/autocomplete";
  import { linter, lintGutter, type Diagnostic } from "@codemirror/lint";
  import { parse as parsePgSql } from "pgsql-ast-parser";
  import { oneDark } from "@codemirror/theme-one-dark";
  import { themeStore } from "#lib/stores/theme.svelte.ts";

  interface Props {
    value: string;
    placeholder?: string;
    onrun?: () => void;
    onlint?: (hasError: boolean) => void;
    schema?: Record<string, string[]>;
  }

  let { value = $bindable(), placeholder = "", onrun, onlint, schema }: Props = $props();

  let host = $state<HTMLDivElement | undefined>(undefined);
  let view: EditorView | undefined;
  const themeCompartment = new Compartment();
  const schemaCompartment = new Compartment();

  // @codemirror/commands' defaultKeymap already binds Mod-Enter to insertBlankLine,
  // which always returns true and so would otherwise swallow the keystroke before
  // it ever reaches this binding. Prec.highest forces this one to be tried first,
  // regardless of where it sits in the extensions array.
  function runKeymap() {
    return Prec.highest(
      keymap.of([
        {
          key: "Mod-Enter",
          run: () => {
            onrun?.();
            return true;
          },
        },
      ])
    );
  }

  // pgsql-ast-parser covers standard DML/DQL/DDL but not utility/admin
  // commands (VACUUM, REINDEX, ANALYZE, COPY, GRANT, EXPLAIN, ...) — verified
  // empirically against the query domain's supported statement set
  // (query.md notes VACUUM/REINDEX as valid `execute` input). Skip linting
  // those rather than flag valid SQL the parser simply doesn't grammar-check.
  const UNSUPPORTED_STATEMENT =
    /^\s*(vacuum|reindex|analyze|copy|grant|revoke|explain|cluster|checkpoint|listen|notify|unlisten|prepare|deallocate|call|do)\b/i;

  // pgsql-ast-parser's thrown error carries no usable position: `err.offset` and
  // `err.token` are not character offsets into the source (verified empirically —
  // they're constant/undefined regardless of where the real error is). The only
  // usable location is baked into `err.message` ("at line N col M"), and even that
  // drifts when `--` line comments precede the error, because the parser's lexer
  // skips comment tokens without keeping its line counter in sync. Blanking out
  // comments (same length, same newlines) before parsing keeps every other
  // character's offset identical while eliminating that drift.
  function blankSqlComments(sql: string): string {
    return sql
      .replace(/--[^\n]*/g, (m) => " ".repeat(m.length))
      .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "));
  }

  const SYNTAX_ERROR_LOCATION = /at line (\d+) col (\d+)/;

  const sqlLinter = linter((view): Diagnostic[] => {
    const text = view.state.doc.toString();
    const trimmed = text.trim();
    if (!trimmed || UNSUPPORTED_STATEMENT.test(trimmed)) {
      onlint?.(false);
      return [];
    }
    try {
      parsePgSql(blankSqlComments(text));
      onlint?.(false);
      return [];
    } catch (err) {
      if (!(err instanceof Error)) {
        onlint?.(false);
        return [];
      }
      onlint?.(true);
      const docLen = view.state.doc.length;
      const loc = SYNTAX_ERROR_LOCATION.exec(err.message);
      let from: number;
      if (loc && Number(loc[1]) >= 1 && Number(loc[1]) <= view.state.doc.lines) {
        const lineInfo = view.state.doc.line(Number(loc[1]));
        const col = Math.max(1, Number(loc[2]));
        from = Math.min(lineInfo.from + col - 1, lineInfo.to);
      } else {
        // No reliable location (e.g. "Unexpected end of input") — anchor at the
        // end of the document rather than guessing a line/col.
        from = Math.max(0, docLen - 1);
      }
      from = Math.min(from, Math.max(0, docLen - 1));
      const to = Math.min(from + 1, docLen);
      return [
        {
          from,
          to,
          severity: "error",
          message: err.message.split("\n")[0] || "SQL syntax error.",
          source: "sql",
        },
      ];
    }
  });

  function buildExtensions() {
    return [
      lineNumbers(),
      highlightActiveLine(),
      highlightActiveLineGutter(),
      history(),
      indentOnInput(),
      bracketMatching(),
      closeBrackets(),
      syntaxHighlighting(defaultHighlightStyle, { fallback: true }),
      schemaCompartment.of(
        sqlLang({ dialect: PostgreSQL, upperCaseKeywords: false, schema: schema ?? {} })
      ),
      autocompletion(),
      placeholderExt(placeholder),
      sqlLinter,
      lintGutter(),
      keymap.of([
        ...closeBracketsKeymap,
        ...defaultKeymap,
        ...historyKeymap,
        ...completionKeymap,
        indentWithTab,
      ]),
      runKeymap(),
      themeCompartment.of(themeStore.isDark ? oneDark : []),
      EditorView.updateListener.of((update) => {
        if (update.docChanged) {
          value = update.state.doc.toString();
        }
      }),
      EditorView.theme({
        "&": { height: "100%", fontSize: "0.8125rem" },
        ".cm-scroller": { fontFamily: "var(--font-mono)", lineHeight: "1.6", overflow: "auto" },
        ".cm-content": { padding: "0.75rem 0" },
        ".cm-gutters": { border: "none" },
      }),
    ];
  }

  onMount(() => {
    if (!host) return;
    view = new EditorView({
      state: EditorState.create({ doc: value, extensions: buildExtensions() }),
      parent: host,
    });
  });

  onDestroy(() => {
    view?.destroy();
  });

  // External changes to `value` (e.g. AI streaming into the box, loading a saved
  // query) need to be pushed into CodeMirror without fighting the user's own typing.
  $effect(() => {
    if (view && value !== view.state.doc.toString()) {
      view.dispatch({
        changes: { from: 0, to: view.state.doc.length, insert: value },
      });
    }
  });

  $effect(() => {
    view?.dispatch({
      effects: themeCompartment.reconfigure(themeStore.isDark ? oneDark : []),
    });
  });

  $effect(() => {
    view?.dispatch({
      effects: schemaCompartment.reconfigure(
        sqlLang({ dialect: PostgreSQL, upperCaseKeywords: false, schema: schema ?? {} })
      ),
    });
  });
</script>

<div class="sql-editor-host" bind:this={host}></div>

<style>
  .sql-editor-host {
    flex: 1;
    min-width: 0;
    min-height: 0;
    overflow: hidden;
  }

  .sql-editor-host :global(.cm-editor) {
    height: 100%;
    background: var(--surface);
  }

  .sql-editor-host :global(.cm-editor.cm-focused) {
    outline: none;
  }

  .sql-editor-host :global(.cm-gutters) {
    background: var(--surface-subtle);
    color: var(--text-muted);
  }

  .sql-editor-host :global(.cm-activeLine) {
    background: color-mix(in oklab, var(--brand) 5%, transparent);
  }

  .sql-editor-host :global(.cm-activeLineGutter) {
    background: color-mix(in oklab, var(--brand) 8%, transparent);
  }

  .sql-editor-host :global(.cm-cursor) {
    border-left-color: var(--brand);
  }

  .sql-editor-host :global(.cm-selectionBackground) {
    background: color-mix(in oklab, var(--brand) 20%, transparent) !important;
  }
</style>
