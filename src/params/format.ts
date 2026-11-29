// The export formats the table routes serve (Phase 4 task 58, D22): `csv` or `json`, anything
// else is not a route here.
export const format = (param: string): "csv" | "json" | undefined =>
  param === "csv" || param === "json" ? param : undefined;
