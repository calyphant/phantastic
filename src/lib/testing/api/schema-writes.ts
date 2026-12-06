import type { HttpHandler } from "msw";
import type { SqlPreviewResponse } from "#lib/api/index.ts";
import { handle } from "./handlers.ts";

/** One request a schema write received: its JSON body (empty when it had none) and its URL. */
export interface SentWrite {
  body: Record<string, unknown>;
  url: URL;
  params: Record<string, unknown>;
}

/** A preview as the server returns one, with `extra` over the defaults. */
export function previewOf(
  sql: string,
  extra: Partial<SqlPreviewResponse> = {}
): SqlPreviewResponse {
  return {
    dry_run: true,
    sql: [sql],
    risk_level: "normal",
    risk_reasons: [],
    status: null,
    ...extra,
  };
}

/** An applied answer for the same SQL. */
export function appliedOf(
  sql: string,
  extra: Partial<SqlPreviewResponse> = {}
): SqlPreviewResponse {
  return previewOf(sql, {
    dry_run: false,
    status: "applied",
    requires_confirmation: false,
    migration_id: "00000000-0000-4000-8000-000000000001",
    ...extra,
  });
}

/**
 * A schema write that records each request and answers it: a preview for `dry_run: true` and an
 * applied change otherwise, unless `answer` returns something else for that request. Specs read
 * `sent` to compare the bodies with the generated request types (C2): what the editor sends is
 * what the wire contract says, field for field.
 */
export function recordWrites<Op extends Parameters<typeof handle>[0]>(
  operation: Op,
  sql: string,
  answer: (sent: SentWrite, index: number) => SqlPreviewResponse | Response | undefined = () =>
    undefined
): { handler: HttpHandler; sent: SentWrite[] } {
  const sent: SentWrite[] = [];
  const handler = handle(operation, async ({ request, params }) => {
    const text = await request.text();
    const write: SentWrite = {
      body: text ? (JSON.parse(text) as Record<string, unknown>) : {},
      url: new URL(request.url),
      params: { ...params },
    };
    sent.push(write);
    const given = answer(write, sent.length - 1);
    if (given) return given as never;
    return (write.body.dry_run === false ? appliedOf(sql) : previewOf(sql)) as never;
  });
  return { handler, sent };
}

/**
 * A `SchemaRefusalResponse` as the schema routes send one: the code, and the server's words in
 * `error` and `detail.message`, which the console shows on the field the code names (D13).
 */
export function refusalOf(status: 400 | 409, code: string, message: string): Response {
  return new Response(
    JSON.stringify({ code, error: message, detail: { code, message }, request_id: "spec" }),
    { status, headers: { "content-type": "application/json" } }
  );
}
