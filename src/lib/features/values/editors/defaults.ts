import type { CellInput } from "#lib/domain/values/encode.ts";
import type { EditorKind } from "#lib/domain/values/editor-kind.ts";

/** What an editor starts from when the person begins typing into an untouched or NULL field. */
export function blankFor(editor: EditorKind): CellInput {
  switch (editor.kind) {
    case "boolean":
      return false;
    case "array":
      return [];
    case "interval":
      return "PT0S";
    default:
      return "";
  }
}
