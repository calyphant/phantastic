<script lang="ts">
  import { closeBrackets } from "@codemirror/autocomplete";
  import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
  import { json } from "@codemirror/lang-json";
  import { bracketMatching } from "@codemirror/language";
  import { Compartment, EditorState } from "@codemirror/state";
  import { linter, type Diagnostic } from "@codemirror/lint";
  import { EditorView, keymap } from "@codemirror/view";
  import { untrack } from "svelte";
  import { tokenTheme } from "#lib/components/code/theme.ts";
  import { checkJson } from "#lib/domain/values/json-check.ts";
  import { jsonProblemMessage } from "../messages.ts";

  // `json` and `jsonb` (task 33) on CodeMirror. The text is what is sent: the server parses it,
  // which is the only way a document that is itself a string survives the trip. The text is
  // checked as PostgreSQL reads it (`checkJson`) on every change: the first problem is underlined
  // in the text and said under it with its line and column, and the field's check refuses the
  // value, so a document the column would refuse is never saved.

  let {
    value = $bindable(""),
    id,
    label,
    describedby,
    invalid = false,
    disabled = false,
    binary = false,
  }: {
    value?: string;
    /** The column is `jsonb`, which refuses more than `json` does. */
    binary?: boolean;
    id: string;
    label: string;
    describedby?: string;
    invalid?: boolean;
    disabled?: boolean;
  } = $props();

  // An empty field is said by the field around this one; only text that is there is placed.
  const finding = $derived(value === "" ? null : checkJson(value, binary));
  const problemId = $derived(`${id}-problem`);
  const described = $derived(
    finding ? [describedby, problemId].filter(Boolean).join(" ") : describedby
  );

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
          linter(
            (current): Diagnostic[] => {
              const text = current.state.doc.toString();
              const found =
                text === ""
                  ? null
                  : checkJson(
                      text,
                      untrack(() => binary)
                    );
              if (!found) return [];
              // A problem at the very end still needs a character to underline.
              const from = Math.min(found.from, Math.max(0, text.length - 1));
              const to = Math.max(from + 1, Math.min(found.to, text.length));
              return [{ from, to, severity: "error", message: jsonProblemMessage(found) }];
            },
            { delay: 250 }
          ),
          tokenTheme,
          // Tab is left to the browser so the editor never traps focus (C29).
          keymap.of([...defaultKeymap, ...historyKeymap]),
          attributes.of(attributesFor(disabled, invalid, described)),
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
      attributes.reconfigure(attributesFor(disabled, invalid, described)),
      editable.reconfigure(editableFor(disabled)),
    ];
    view?.dispatch({ effects });
  });
</script>

<div
  bind:this={host}
  data-slot="json-editor"
  class="max-h-64 min-h-20 overflow-auto rounded-md border bg-surface font-mono text-sm"
  class:border-destructive={invalid || finding !== null}
></div>
{#if finding}
  <p id={problemId} class="font-mono text-xs text-destructive" data-testid="json-problem">
    {jsonProblemMessage(finding)}
  </p>
{/if}
