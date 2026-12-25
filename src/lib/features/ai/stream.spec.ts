import { describe, expect, it, vi } from "vitest";
import { sseResponse } from "#lib/testing/realtime/sse-stream.ts";
import { AiStreamRunner } from "./stream.svelte.ts";

describe("AiStreamRunner", () => {
  it("accumulates streamed chunks and calls onComplete on done", async () => {
    const onComplete = vi.fn();
    const runner = new AiStreamRunner();
    const ok = await runner.run(
      async () =>
        sseResponse([
          { type: "chunk", text: "SELECT " },
          { type: "chunk", text: "1;" },
          { type: "done" },
        ]),
      { onComplete }
    );
    expect(ok).toBe(true);
    expect(runner.status).toBe("done");
    expect(runner.text).toBe("SELECT 1;");
    expect(onComplete).toHaveBeenCalledTimes(1);
  });

  it("keeps partial text on torn stream and maps in-stream 429 error status", async () => {
    const runner = new AiStreamRunner();
    const torn = await runner.run(async () => sseResponse([{ type: "chunk", text: "Partial" }]));
    expect(torn).toBe(false);
    expect(runner.status).toBe("torn");
    expect(runner.text).toBe("Partial");

    const errored = await runner.run(async () =>
      sseResponse([{ type: "error", error: "Quota exceeded", status: 429 }])
    );
    expect(errored).toBe(false);
    expect(runner.status).toBe("error");
    expect(runner.failure?.kind).toBe("rate_limited");
  });
});
