<script lang="ts">
  import { autocompletion, closeBrackets } from "@codemirror/autocomplete";
  import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
  import { PostgreSQL, sql, type SQLNamespace } from "@codemirror/lang-sql";
  import { bracketMatching } from "@codemirror/language";
  import { Compartment, EditorState } from "@codemirror/state";
  import {
    EditorView,
    highlightActiveLine,
    keymap,
    lineNumbers,
    placeholder as placeholderText,
  } from "@codemirror/view";
  import { untrack } from "svelte";
  import { tokenTheme } from "./theme.ts";

  let {
    value = $bindable(""),
    label,
    schema,
    disabled = false,
    placeholder,
    onSubmit,
  }: {
    /** The SQL. Typing writes it; setting it from outside replaces the document. */
    value?: string;
    /** Names the editor for assistive technology. */
    label: string;
    /** Tables and their columns for completion, as `{ "public.users": ["id", "email"] }`. */
    schema?: SQLNamespace;
    disabled?: boolean;
    placeholder?: string;
    /** Mod-Enter, the usual "run" shortcut, with the current SQL. */
    onSubmit?: (sql: string) => void;
  } = $props();

  let host = $state<HTMLDivElement>();
  let view: EditorView | undefined;
  let mounted = $state(false);

  const language = new Compartment();
  const editable = new Compartment();
  const attributes = new Compartment();
  const hint = new Compartment();

  const languageFor = (namespace: SQLNamespace | undefined) =>
    sql({ dialect: PostgreSQL, schema: namespace, upperCaseKeywords: true });
  const editableFor = (off: boolean) => [
    EditorView.editable.of(!off),
    EditorState.readOnly.of(off),
  ];
  const attributesFor = (name: string, off: boolean) =>
    EditorView.contentAttributes.of({
      "aria-label": name,
      ...(off ? { "aria-disabled": "true" } : {}),
    });
  const hintFor = (text: string | undefined) => (text ? placeholderText(text) : []);

  let latestOnSubmit = $derived(onSubmit);
  let latestDisabled = $derived(disabled);

  $effect(() => {
    if (!host) return;
    const created = new EditorView({
      parent: host,
      state: EditorState.create({
        doc: untrack(() => value),
        extensions: untrack(() => [
          lineNumbers(),
          history(),
          bracketMatching(),
          closeBrackets(),
          highlightActiveLine(),
          autocompletion(),
          // Tab is left to the browser so the editor never traps keyboard focus (C29).
          keymap.of([
            {
              key: "Mod-Enter",
              run: (v) => {
                if (v.composing || latestDisabled) return false;
                if (!latestOnSubmit) return false;
                latestOnSubmit(v.state.doc.toString());
                return true;
              },
            },
            ...defaultKeymap,
            ...historyKeymap,
          ]),
          tokenTheme,
          EditorView.lineWrapping,
          language.of(languageFor(schema)),
          editable.of(editableFor(disabled)),
          attributes.of(attributesFor(label, disabled)),
          hint.of(hintFor(placeholder)),
          // The editor is the one writer of `value` from typing. The effect below only writes the
          // view, and only when they differ, so neither side can undo the other (archive entry
          // `svelte5-competing-effects-revert-bindable-state.md`).
          EditorView.updateListener.of((update) => {
            if (update.docChanged) value = update.state.doc.toString();
          }),
        ]),
      }),
    });
    view = created;
    mounted = true;
    return () => {
      created.destroy();
      view = undefined;
      mounted = false;
    };
  });

  $effect(() => {
    const next = value;
    if (view && view.state.doc.toString() !== next) {
      view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: next } });
    }
  });

  $effect(() => {
    const next = languageFor(schema);
    view?.dispatch({ effects: language.reconfigure(next) });
  });

  $effect(() => {
    const next = [
      editable.reconfigure(editableFor(disabled)),
      attributes.reconfigure(attributesFor(label, disabled)),
      hint.reconfigure(hintFor(placeholder)),
    ];
    view?.dispatch({ effects: next });
  });
</script>

<div data-slot="sql-editor" bind:this={host} class:opacity-60={disabled}>
  {#if !mounted}
    <pre
      class="min-h-24 overflow-x-auto rounded-md border bg-surface p-2 font-mono text-sm whitespace-pre-wrap">{value}</pre>
  {/if}
</div>
