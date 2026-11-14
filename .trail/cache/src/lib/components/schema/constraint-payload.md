# src/lib/components/schema/constraint-payload.ts

- parseConstraintColumns · function · L6-L11 — function parseConstraintColumns(raw: string): string[]
- validateConstraintName · function · L15-L22 — function validateConstraintName(name: string): string | null
- validateColumnsForm · function · L24-L29 — function validateColumnsForm(name: string, columnsRaw: string): string | null
- CheckOperator · type · L32-L32 — type CheckOperator = (typeof CHECK_OPERATORS)[number];
- isNullCheckOperator · function · L34-L36 — function isNullCheckOperator(operator: string): boolean
- validateCheckForm · function · L38-L50 — function validateCheckForm( name: string, column: string, operator: string, value: string ): string | null
- buildCheckExpression · function · L55-L60 — function buildCheckExpression(column: string, operator: string, value: string): string
- validateForeignKeyForm · function · L62-L75 — function validateForeignKeyForm( name: string, columnsRaw: string, refTable: string, refColumnsRaw: string ): string | null
- toggleConstraintColumn · function · L78-L83 — function toggleConstraintColumn(raw: string, column: string, available: string[]): string
