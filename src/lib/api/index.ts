// The only public surface of the API layer. Generated code is imported nowhere else (lint enforces it).
export {
  ApiError,
  errorEnvelope,
  fieldErrorsOf,
  isApiError,
  nextActionsOf,
  toApiError,
  type FieldError,
  type NextAction,
} from "./errors";
export { apiBase } from "./config";
export { publicClient } from "./public";
export { createApiClient, type Client } from "./client";
export {
  ACCOUNT,
  WORKSPACE_HEADER,
  expiryCookie,
  isWorkspaceId,
  scopeKey,
  workspace,
  type Scope,
} from "./scope";
export { REFRESH_REQUIRED, SESSION_ENDED } from "./proxy-fetch";
export {
  browserClient,
  enterWorkspace,
  keepSessionFresh,
  onSessionEnded,
  signIn,
  signOut,
} from "./browser";
export * from "./auth";
