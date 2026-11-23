// The zod4 subpath, not the `adapters` barrel: the barrel re-exports every adapter, and Vine's
// lazy import pulls Node's `node:dns` into the browser build (C50).
import {
  zod as zod4,
  zodClient as zod4Client,
  type ZodValidationSchema,
} from "sveltekit-superforms/adapters/zod4";
import type {
  ClientValidationAdapter,
  Infer,
  InferIn,
  ValidationAdapter,
} from "sveltekit-superforms/adapters";

// A form validates against the request body's generated zod schema (decision D4), so a limit the
// API sets (`maxLength`, `pattern`, a minimum) reaches the browser without being written again by
// hand (C2). The server half is for `superValidate` in a form action; the client half is for
// `superForm`'s `validators`, which also derives the input constraints (`maxlength`, `pattern`).

export interface FormSchema<T extends ZodValidationSchema> {
  server: ValidationAdapter<Infer<T, "zod4">, InferIn<T, "zod4">>;
  client: ClientValidationAdapter<Infer<T, "zod4">, InferIn<T, "zod4">>;
}

/** Both superforms adapters for one generated schema, such as `zAccessRequestBody`. */
export function formSchema<T extends ZodValidationSchema>(schema: T): FormSchema<T> {
  return { server: zod4(schema), client: zod4Client(schema) };
}
