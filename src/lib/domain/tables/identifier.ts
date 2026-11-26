// The table routes accept only names of letters, digits and underscores (tables.md, "Identifier
// Rules"); anything else is a `422`. Postgres allows far more, so the console checks first and
// says why a table or schema cannot be opened here, instead of sending a request it knows fails.

const IDENTIFIER = /^[a-zA-Z0-9_]+$/;

/** Whether `name` can be sent as a schema, table or column name to the table routes (D1). */
export function isIdentifier(name: string): boolean {
  return IDENTIFIER.test(name);
}
