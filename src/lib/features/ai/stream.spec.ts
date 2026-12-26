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

  it("rejects duplicate concurrent runs and prevents stopped runs from overwriting newer ones", async () => {
    const onCompleteFirst = vi.fn();
    const onCompleteSecond = vi.fn();
    const runner = new AiStreamRunner();

    const first = runner.run(
      async (signal) =>
        new Promise<Response>((resolve, reject) => {
          signal.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")));
          setTimeout(
            () => resolve(sseResponse([{ type: "chunk", text: "stale" }, { type: "done" }])),
            50
          );
        }),
      { onComplete: onCompleteFirst }
    );

    const rejected = await runner.run(async () =>
      sseResponse([{ type: "chunk", text: "dup" }, { type: "done" }])
    );
    expect(rejected).toBe(false);

    runner.stop();
    const second = runner.run(
      async () => sseResponse([{ type: "chunk", text: "fresh" }, { type: "done" }]),
      { onComplete: onCompleteSecond }
    );

    const [ok1, ok2] = await Promise.all([first, second]);
    expect(ok1).toBe(false);
    expect(ok2).toBe(true);
    expect(runner.status).toBe("done");
    expect(runner.text).toBe("fresh");
    expect(onCompleteFirst).not.toHaveBeenCalled();
    expect(onCompleteSecond).toHaveBeenCalledTimes(1);
  });
});
