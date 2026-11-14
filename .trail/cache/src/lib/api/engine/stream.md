# src/lib/api/engine/stream.ts

- readTableSseStream · function · L3-L28 — async function* readTableSseStream(response: Response): AsyncGenerator<TableStreamEvent>
- drainFrames · function · L30-L44 — function* drainFrames( input: string, setRemaining: (remaining: string) => void ): Generator<TableStreamEvent>
- findBoundary · function · L46-L53 — function findBoundary(value: string): { index: number; length: number } | -1
- parseFrame · function · L55-L79 — function parseFrame(frame: string): TableStreamEvent | null
