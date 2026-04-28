import type { ApiResult } from "../types";

export interface ExportStatsHeaders {
  database?: string;
  tables?: number;
  views?: number;
  matViews?: number;
  enums?: number;
}

export interface BlobDownloadAnalysis {
  ok: boolean;
  filename: string;
  usedFallbackFilename: boolean;
  contentType?: string | null;
  expectedContentTypes?: string[];
  warnings: string[];
  stats?: ExportStatsHeaders;
  requestId?: string;
}

export interface BlobDownloadOptions {
  expectedContentTypes?: string[];
  appendAnchorToDom?: boolean;
}

function extractFilenameFromContentDisposition(
  contentDisposition: string | null | undefined
): string | undefined {
  if (!contentDisposition) return undefined;

  const filenameStar = /filename\*\s*=\s*([^;]+)/i.exec(contentDisposition)?.[1]?.trim();
  if (filenameStar) {
    const withoutQuotes = filenameStar.replace(/^"|"$/g, "");
    const encoded = withoutQuotes.split("''").pop() ?? withoutQuotes;
    try {
      return decodeURIComponent(encoded);
    } catch {
      return encoded;
    }
  }

  const filename = /filename\s*=\s*("?)([^";]+)\1/i.exec(contentDisposition)?.[2];
  if (filename) return filename.trim();
  return undefined;
}

function parseExportStats(headers: Headers): ExportStatsHeaders | undefined {
  const parseNumber = (value: string | null): number | undefined => {
    if (!value) return undefined;
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : undefined;
  };

  const stats: ExportStatsHeaders = {
    database: headers.get("X-Export-Database") ?? undefined,
    tables: parseNumber(headers.get("X-Export-Stats-Tables")),
    views: parseNumber(headers.get("X-Export-Stats-Views")),
    matViews: parseNumber(headers.get("X-Export-Stats-MatViews")),
    enums: parseNumber(headers.get("X-Export-Stats-Enums")),
  };

  const hasValue = Object.values(stats).some((value) => value !== undefined);
  return hasValue ? stats : undefined;
}

export function analyzeBlobDownload(
  result: ApiResult<Blob>,
  fallbackName: string,
  options: BlobDownloadOptions = {}
): BlobDownloadAnalysis {
  const expected = options.expectedContentTypes;
  const contentType = result.meta.contentType;
  const warnings: string[] = [];
  const filename = extractFilenameFromContentDisposition(
    result.meta.headers.get("Content-Disposition")
  );

  if (result.ok && !filename) {
    warnings.push("Missing Content-Disposition filename; fallback filename used.");
  }

  if (result.ok && expected && expected.length > 0) {
    const normalized = (contentType ?? "").toLowerCase();
    const matchesExpected = expected.some((candidate) =>
      normalized.includes(candidate.toLowerCase())
    );
    if (!matchesExpected) {
      warnings.push(
        `Unexpected content type '${contentType ?? "unknown"}'; expected one of: ${expected.join(", ")}.`
      );
    }
  }

  return {
    ok: result.ok,
    filename: filename ?? fallbackName,
    usedFallbackFilename: !filename,
    contentType,
    expectedContentTypes: expected,
    warnings,
    stats: parseExportStats(result.meta.headers),
    requestId: result.meta.requestId,
  };
}

export async function downloadBlob(
  result: ApiResult<Blob>,
  fallbackName: string,
  options: BlobDownloadOptions = {}
) {
  const analysis = analyzeBlobDownload(result, fallbackName, options);
  if (!result.ok) return result;

  if (typeof document === "undefined") {
    analysis.warnings.push(
      "Document is unavailable; download cannot be initiated in this runtime."
    );
    return result;
  }

  const href = URL.createObjectURL(result.data);
  const anchor = document.createElement("a");
  anchor.href = href;
  anchor.download = analysis.filename;

  if (options.appendAnchorToDom ?? true) {
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
  } else {
    anchor.click();
  }

  setTimeout(() => URL.revokeObjectURL(href), 0);
  return result;
}
