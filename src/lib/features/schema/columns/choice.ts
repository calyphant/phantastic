import { typeSql } from "#lib/domain/schema/column-types.ts";
import type { TypeChoice } from "./ColumnTypePicker.svelte";

// The picker's choice as the bodies want it. `addColumn` takes `vector` with its dimensions in
// `vector_dimensions`; the alter route takes the whole type text, such as `vector(1536)`.

export const emptyChoice = (name = ""): TypeChoice => ({
  name,
  length: null,
  precision: null,
  scale: null,
  dimensions: null,
  array: false,
});

export function choiceSql(choice: TypeChoice): string {
  return typeSql({ name: choice.name }, choice);
}

/** The `data_type` and `vector_dimensions` of a new column. */
export function choiceColumn(choice: TypeChoice): {
  data_type: string;
  vector_dimensions?: number;
} {
  if (choice.name === "vector" && choice.dimensions && !choice.array) {
    return { data_type: "vector", vector_dimensions: choice.dimensions };
  }
  return { data_type: choiceSql(choice) };
}
