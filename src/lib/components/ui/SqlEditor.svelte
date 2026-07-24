<!-- src/lib/components/ui/SqlEditor.svelte -->
<!-- CodeMirror 6 SQL editor. Wraps @codemirror/lang-sql for syntax highlighting +
     keyword/table autocomplete; the shell (gutter, run shortcut) mirrors the plain
     textarea it replaces so callers don't need to change their layout. -->
<script lang="ts">
  import { onMount, onDestroy } from "svelte";
  import { EditorState, Compartment } from "@codemirror/state";
  import { EditorView, keymap, lineNumbers, highlightActiveLine, highlightActiveLineGutter, placeholder as placeholderExt } from "@codemirror/view";
  import { defaultKeymap, historyKeymap, history, indentWithTab } from "@codemirror/commands";
  import { sql as sqlLang, PostgreSQL } from "@codemirror/lang-sql";
  import { syntaxHighlighting, defaultHighlightStyle, bracketMatching, indentOnInput } from "@codemirror/language";
  import { closeBrackets, closeBracketsKeymap, autocompletion, completionKeymap } from "@codemirror/autocomplete";
  import { oneDark } from "@codemirror/theme-one-dark";
  import { themeStore } from "$lib/stores/theme.svelte";

  interface Props {
    value: string;
    placeholder?: string;
    onrun?: () => void;
    schema?: Record<string, string[]>;
  }

  let { value = $bindable(), placeholder = "", onrun, schema }: Props = $props();

  let host = $state<HTMLDivElement | undefined>(undefined);
  let view: EditorView | undefined;
  const themeCompartment = new Compartment();
  const schemaCompartment = new Compartment();

  function runKeymap() {
    return keymap.of([
      {
        key: "Mod-Enter",
        run: () => {
          onrun?.();
          return true;
        },
      },
    ]);
  }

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
