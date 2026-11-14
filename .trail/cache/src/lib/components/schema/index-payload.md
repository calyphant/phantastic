# src/lib/components/schema/index-payload.ts

- parseIndexColumns · function · L6-L11 — function parseIndexColumns(raw: string): string[]
- validateIndexName · function · L15-L22 — function validateIndexName(name: string): string | null
- validateIndexForm · function · L24-L29 — function validateIndexForm(name: string, columnsRaw: string): string | null
- ParsedOptions · type · L31-L31 — type ParsedOptions = Record<string, string | number | boolean>;
- parseWithOptions · function · L33-L56 — function parseWithOptions(raw: string): { options: ParsedOptions | undefined; error: string | null; }
- parseOpclass · function · L58-L82 — function parseOpclass( raw: string, columns: string[] ): { opclass: Record<string, string> | undefined; error: string | null }
- mergeWithOptions · function · L84-L90 — function mergeWithOptions( vector: ParsedOptions | undefined, generic: ParsedOptions | undefined ): ParsedOptions | undefined
- toggleIndexColumn · function · L96-L101 — function toggleIndexColumn(raw: string, column: string, available: string[]): string
- supportsVectorOptions · function · L116-L121 — function supportsVectorOptions(methodName: string, withOptions: string[]): boolean
