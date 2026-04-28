export type ParsedImportData = {
  columns: string[];
  rows: Record<string, unknown>[];
  totalRows: number;
};

type WorkerSuccess = {
  type: "parsed";
  columns: string[];
  rows: Record<string, unknown>[];
  totalRows: number;
};

type WorkerFailure = {
  type: "error";
  error: string;
};

type WorkerResponse = WorkerSuccess | WorkerFailure;

export async function parseImportFile(file: File): Promise<ParsedImportData> {
  const buffer = await file.arrayBuffer();

  return new Promise<ParsedImportData>((resolve, reject) => {
    const worker = new Worker(new URL("../workers/import-parser.worker.ts", import.meta.url), {
      type: "module",
    });

    worker.onmessage = (event: MessageEvent<WorkerResponse>) => {
      const response = event.data;
      worker.terminate();
      if (response.type === "error") {
        reject(new Error(response.error));
        return;
      }
      resolve({
        columns: response.columns,
        rows: response.rows,
        totalRows: response.totalRows,
      });
    };

    worker.onerror = (event) => {
      worker.terminate();
      reject(new Error(event.message || "Failed to parse import file."));
    };

    worker.postMessage({
      type: "parse",
      fileName: file.name,
      mimeType: file.type,
      buffer,
    });
  });
}
