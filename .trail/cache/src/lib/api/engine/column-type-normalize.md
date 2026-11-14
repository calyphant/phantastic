# src/lib/api/engine/column-type-normalize.ts

- NormalizedColumnType · interface · L10-L17 — interface NormalizedColumnType
- normalizeColumnType · function · L30-L45 — function normalizeColumnType(dataType: string): NormalizedColumnType
- validateTypeLength · function · L55-L62 — function validateTypeLength(pgType: string, typmod: string | null): string | null
- selectColumnTypmod · function · L68-L77 — function selectColumnTypmod( pgType: string, formLength: string, preserved: string | null ): string | null
- emitColumnTypeText · function · L79-L88 — function emitColumnTypeText( pgType: string, typmod: string | null, arrayDimensions: number ): string
