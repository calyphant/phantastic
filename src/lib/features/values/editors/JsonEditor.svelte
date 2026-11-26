<script lang="ts">
  import { closeBrackets } from "@codemirror/autocomplete";
  import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
  import { json } from "@codemirror/lang-json";
  import { bracketMatching } from "@codemirror/language";
  import { Compartment, EditorState } from "@codemirror/state";
  import { EditorView, keymap } from "@codemirror/view";
  import { untrack } from "svelte";
  import { tokenTheme } from "#lib/components/code/theme.ts";

  // `json` and `jsonb` (task 33) on CodeMirror. The text is what is sent: the server parses it,
  // which is the only way a document that is itself a string survives the trip. The field's check
  // refuses text that does not parse.

  let {
    value = $bindable(""),
    id,
    label,
    describedby,
    invalid = false,
    disabled = false,
  }: {
    value?: string;
    id: string;
    label: string;
    describedby?: string;
    invalid?: boolean;
    disabled?: boolean;
  } = $props();

  let host = $state<HTMLDivElement>();
  let view: EditorView | undefined;
  const attributes = new Compartment();
  const editable = new Compartment();

  const attributesFor = (off: boolean, bad: boolean, described: string | undefined) =>
    EditorView.contentAttributes.of({
      id,
      "aria-label": label,
      ...(described ? { "aria-describedby": described } : {}),
      ...(bad ? { "aria-invalid": "true" } : {}),
      ...(off ? { "aria-disabled": "true" } : {}),
    });
  const editableFor = (off: boolean) => [
    EditorView.editable.of(!off),
    EditorState.readOnly.of(off),
  ];

  $effect(() => {
    if (!host) return;
    const created = new EditorView({
      parent: host,
      state: EditorState.create({
        doc: untrack(() => value),
        extensions: untrack(() => [
          history(),
          bracketMatching(),
          closeBrackets(),
          json(),
          tokenTheme,
          // Tab is left to the browser so the editor never traps focus (C29).
          keymap.of([...defaultKeymap, ...historyKeymap]),
          attributes.of(attributesFor(disabled, invalid, describedby)),
          editable.of(editableFor(disabled)),
          EditorView.updateListener.of((update) => {
            if (update.docChanged) value = update.state.doc.toString();
          }),
        ]),
      }),
    });
    view = created;
    return () => {
      created.destroy();
      view = undefined;
    };
  });

  $effect(() => {
    const next = value;
    if (view && view.state.doc.toString() !== next) {
      view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: next } });
    }
  });

  $effect(() => {
    const effects = [
      attributes.reconfigure(attributesFor(disabled, invalid, describedby)),
      editable.reconfigure(editableFor(disabled)),
    ];
    view?.dispatch({ effects });
  });
</script>

<div
  bind:this={host}
  data-slot="json-editor"
  class="max-h-64 min-h-20 overflow-auto rounded-md border bg-surface font-mono text-sm"
  class:border-destructive={invalid}
></div>
