import type { CheckFailure } from "#lib/domain/values/check.ts";
import type { JsonFinding, JsonProblem } from "#lib/domain/values/json-check.ts";
import type { EditorKind } from "#lib/domain/values/editor-kind.ts";
import { m } from "#paraglide/messages.js";

// Why a typed value cannot be sent, in the person's terms. Every reason `encodeValue` and
// `encodeFilter` give has words here, so a field never shows a code.

export type ValueRefusal = CheckFailure | "no_operator" | "empty_list";

const MESSAGES = {
  masked: m.value_refused_masked,
  not_an_integer: m.value_refused_not_an_integer,
  out_of_range: m.value_refused_out_of_range,
  not_a_number: m.value_refused_not_a_number,
  not_a_boolean: m.value_refused_not_a_boolean,
  not_a_timestamp: m.value_refused_not_a_timestamp,
  not_a_date: m.value_refused_not_a_date,
  not_a_duration: m.value_refused_not_a_duration,
  not_a_time: m.value_refused_not_a_time,
  not_a_uuid: m.value_refused_not_a_uuid,
  not_a_vector: m.value_refused_not_a_vector,
  wrong_dimensions: m.value_refused_wrong_dimensions,
  not_an_address: m.value_refused_not_an_address,
  not_a_range: m.value_refused_not_a_range,
  not_a_multirange: m.value_refused_not_a_multirange,
  not_base64: m.value_refused_not_base64,
  not_json: m.value_refused_not_json,
  json_lone_surrogate: m.value_refused_json_lone_surrogate,
  jsonb_null_character: m.value_refused_jsonb_null_character,
  jsonb_number_out_of_range: m.value_refused_jsonb_number_out_of_range,
  not_an_array: m.value_refused_not_an_array,
  not_text: m.value_refused_not_text,
  no_operator: m.value_refused_no_operator,
  empty_list: m.value_refused_empty_list,
  too_many_digits: m.value_refused_too_many_digits,
  too_many_decimals: m.value_refused_too_many_decimals,
  too_long: m.value_refused_too_long,
  too_precise: m.value_refused_too_precise,
  not_listed: m.value_refused_not_listed,
} satisfies Record<ValueRefusal, () => string>;

export const valueRefusalMessage = (reason: ValueRefusal): string => MESSAGES[reason]();

/** What an editor's text box takes, said when a key or a paste is refused (`acceptOnly`). */
export function typingHint(editor: EditorKind): string {
  switch (editor.kind) {
    case "integer":
      return m.field_typing_whole();
    case "numeric":
      return editor.scale !== null && editor.precision !== null
        ? m.field_typing_decimal_limits({
            whole: editor.precision - editor.scale,
            scale: editor.scale,
          })
        : m.field_typing_decimal();
    case "float":
      return m.field_typing_float();
    case "uuid":
      return m.field_typing_uuid();
    case "address":
      return editor.type === "inet" || editor.type === "cidr"
        ? m.field_typing_ip()
        : m.field_typing_mac();
    case "sparsevec":
      return m.field_typing_sparsevec();
    default:
      return "";
  }
}

const JSON_PROBLEMS = {
  empty: m.json_problem_empty,
  unexpected_end: m.json_problem_unexpected_end,
  expected_value: m.json_problem_expected_value,
  expected_key: m.json_problem_expected_key,
  expected_colon: m.json_problem_expected_colon,
  expected_comma_or_bracket: m.json_problem_expected_comma_or_bracket,
  expected_comma_or_brace: m.json_problem_expected_comma_or_brace,
  bad_escape: m.json_problem_bad_escape,
  control_character: m.json_problem_control_character,
  bad_number: m.json_problem_bad_number,
  trailing_text: m.json_problem_trailing_text,
  lone_surrogate: m.value_refused_json_lone_surrogate,
  null_character: m.value_refused_jsonb_null_character,
  number_out_of_range: m.value_refused_jsonb_number_out_of_range,
} satisfies Record<JsonProblem, () => string>;

/** Where a JSON document stops parsing and why, as the JSON editor shows it under the text. */
export const jsonProblemMessage = (finding: JsonFinding): string =>
  m.json_problem_at({
    line: finding.line,
    column: finding.column,
    problem: JSON_PROBLEMS[finding.problem](),
  });
