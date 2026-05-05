export interface ScopedApiMessage {
  title: string;
  message?: string;
}

export function workspaceScopedStatusMessage(status?: number): ScopedApiMessage | null {
  if (status === 402) {
    return {
      title: "Plan limit reached",
      message: "Your current plan has reached its limit. Upgrade to continue.",
    };
  }

  if (status === 403) {
    return {
      title: "Permission denied",
      message: "You don’t have permission for this action in the current workspace.",
    };
  }

  if (status === 404) {
    return {
      title: "Not found in current workspace",
      message: "This item was not found in your current workspace or is no longer accessible.",
    };
  }

  if (status === 409) {
    return {
      title: "Conflict detected",
      message: "Another change is already in progress. Refresh and try again.",
    };
  }

  if (status === 429) {
    return {
      title: "Too many requests",
      message: "You’ve hit a temporary concurrency/rate limit. Please retry shortly.",
    };
  }

  return null;
}
