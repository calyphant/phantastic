import type { ApiError, ApiErrorDetail, ApiFailure, FastApiValidationError } from "./types";

interface FastApiErrorBody {
  detail?: ApiErrorDetail;
}

export function isValidationDetail(detail: ApiErrorDetail): detail is FastApiValidationError[] {
  return Array.isArray(detail);
}

export function detailText(detail: ApiErrorDetail): string | null {
  if (typeof detail === "string") return detail;
  if (detail && !Array.isArray(detail)) return detail.message;
  if (Array.isArray(detail)) return detail.map((entry) => entry.msg).join(" ");
  return null;
}

export function isRequiresVerificationFailure(failure: ApiFailure): boolean {
  const detail = failure.error.detail;
  return (
    !Array.isArray(detail) && typeof detail === "object" && detail?.requires_verification === true
  );
}

export function normalizeApiError(status: number, body: unknown): ApiError {
  const detail = readDetail(body);
  const message = detailText(detail) ?? defaultMessageForStatus(status);
  return { error: message, detail, status };
}

function readDetail(body: unknown): ApiErrorDetail {
  if (!isRecord(body) || !("detail" in body)) return null;
  const detail = (body as FastApiErrorBody).detail;
  if (detail === undefined) return null;
  if (typeof detail === "string" || detail === null || isValidationDetail(detail)) return detail;
  if (isRequiresVerificationDetail(detail)) return detail;
  return null;
}

function isRequiresVerificationDetail(value: unknown): value is ApiErrorDetail {
  if (!isRecord(value)) return false;
  return value.requires_verification === true && typeof value.message === "string";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function defaultMessageForStatus(status: number): string {
  if (status === 400) return "The request could not be completed.";
  if (status === 401) return "Authentication failed.";
  if (status === 403) return "This action is not allowed.";
  if (status === 404) return "The requested resource was not found.";
  if (status === 409) return "The request conflicts with the current state.";
  if (status === 422) return "Please check the submitted fields.";
  if (status === 429) return "Too many attempts. Please try again later.";
  if (status === 503) return "This service is temporarily unavailable.";
  return "Something went wrong.";
}

export function isAiQuotaFailure(failure: ApiFailure): boolean {
  const detail = detailText(failure.error.detail)?.toLowerCase() ?? "";
  return failure.meta.status === 429 && detail.includes("quota");
}

export function isAiSchemaCacheFailure(failure: ApiFailure): boolean {
  const detail = detailText(failure.error.detail)?.toLowerCase() ?? "";
  return failure.meta.status === 400 && detail.includes("cache");
}

export function isAiUnavailableFailure(failure: ApiFailure): boolean {
  return failure.meta.status === 503;
}
