export type HttpMethod = "GET" | "POST" | "PATCH" | "PUT" | "DELETE";

export interface ApiErrorShape {
  error: string;
  code: string;
  detail: unknown;
  request_id: string;
}

export interface ApiEnvelope<T> {
  data: T;
  requestId?: string;
  processTime?: string;
}

export class ApiError extends Error {
  status: number;
  code: string;
  detail: unknown;
  requestId?: string;

  constructor(
    status: number,
    payload: Partial<ApiErrorShape> & { error?: string },
  ) {
    super(payload.error ?? "Request failed");
    this.status = status;
    this.code = payload.code ?? "HTTP_ERROR";
    this.detail = payload.detail ?? null;
    this.requestId = payload.request_id;
  }
}
