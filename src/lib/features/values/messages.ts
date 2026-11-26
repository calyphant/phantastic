import type { CheckFailure } from "#lib/domain/values/check.ts";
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
