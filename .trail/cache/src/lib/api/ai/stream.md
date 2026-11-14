# src/lib/api/ai/stream.ts

- readAiSseStream · function · L3-L28 — async function* readAiSseStream(response: Response): AsyncGenerator<AiStreamEvent>
- drainFrames · function · L30-L44 — function* drainFrames( input: string, setRemaining: (remaining: string) => void ): Generator<AiStreamEvent>
- findBoundary · function · L46-L53 — function findBoundary(value: string): { index: number; length: number } | -1
- parseFrame · function · L55-L92 — function parseFrame(frame: string): AiStreamEvent | null
