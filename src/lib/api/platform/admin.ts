import type { ApiClient } from "../client";
import type { Tier } from "../types";

export class AdminApi {
  constructor(private client: ApiClient) {}

  users(query?: {
    search?: string;
    tier?: Tier;
    is_active?: boolean;
    limit?: number;
    offset?: number;
  }) {
    return this.client.request<{
      users: Array<{
        id: string;
        email: string;
        full_name: string | null;
        tier: Tier;
        is_active: boolean;
        is_verified: boolean;
        is_superadmin: boolean;
        created_at: string;
      }>;
      total: number;
      limit: number;
      offset: number;
    }>("/admin/users", { query });
  }

  user(id: string) {
    return this.client.request<{
      id: string;
      email: string;
      full_name: string | null;
      tier: Tier;
      is_active: boolean;
      is_verified: boolean;
      is_superadmin: boolean;
      created_at: string;
      preferences: Record<string, unknown>;
    }>(`/admin/users/${id}`);
  }

  setTier(id: string, tier: Tier) {
    return this.client.request<{ tier: Tier }>(`/admin/users/${id}/tier`, {
      method: "PATCH",
      body: { tier },
    });
  }

  ban(id: string, ban: boolean) {
    return this.client.request<{ banned: boolean }>(`/admin/users/${id}/ban`, {
      method: "PATCH",
      body: { ban },
    });
  }

  verify(id: string) {
    return this.client.request<{ verified: boolean }>(`/admin/users/${id}/verify`, {
      method: "PATCH",
    });
  }

  stats() {
    return this.client.request<{
      users: {
        total: number;
        new_last_30_days: number;
        by_tier: Partial<Record<Tier, number>>;
      };
      connections: number;
      backups: number;
      migrations_applied: number;
    }>("/admin/stats");
  }

  audit(query?: { filter_user_id?: string; action?: string; limit?: number; offset?: number }) {
    return this.client.request<{
      logs: Array<{
        id: string;
        user_id: string;
        action: string;
        resource_type: string;
        resource_id: string;
        diff: { before: Record<string, unknown>; after: Record<string, unknown> };
        ip_address: string;
        created_at: string;
      }>;
    }>("/admin/audit", { query });
  }

  setFlag(body: { flag_name: string; user_id: string; enabled: boolean; ttl_days?: number }) {
    return this.client.request<{
      set: boolean;
      flag: string;
      user_id: string;
      enabled: boolean;
    }>("/admin/flags", { method: "POST", body });
  }

  removeFlag(flagName: string, targetUserId: string) {
    return this.client.request<{ removed: true }>(`/admin/flags/${flagName}/${targetUserId}`, {
      method: "DELETE",
    });
  }

  validateUsersQuery(query?: {
    search?: string;
    limit?: number;
    offset?: number;
  }): { valid: boolean; errors: string[] } {
    const errors: string[] = [];
    if (!query) return { valid: true, errors };
    if (query.limit != null && (query.limit < 1 || query.limit > 200)) {
      errors.push("limit must be between 1 and 200.");
    }
    if (query.offset != null && query.offset < 0) {
      errors.push("offset must be zero or greater.");
    }
    if (query.search != null && query.search.length > 200) {
      errors.push("search must be 200 characters or fewer.");
    }
    return { valid: errors.length === 0, errors };
  }

  validateAuditQuery(query?: {
    filter_user_id?: string;
    action?: string;
    limit?: number;
    offset?: number;
  }): { valid: boolean; errors: string[] } {
    const errors: string[] = [];
    if (!query) return { valid: true, errors };
    if (query.limit != null && (query.limit < 1 || query.limit > 500)) {
      errors.push("limit must be between 1 and 500.");
    }
    if (query.offset != null && query.offset < 0) {
      errors.push("offset must be zero or greater.");
    }
    return { valid: errors.length === 0, errors };
  }

  validateFlagInput(body: {
    flag_name: string;
    user_id: string;
    enabled: boolean;
    ttl_days?: number;
  }): { valid: boolean; errors: string[] } {
    const errors: string[] = [];
    if (!body.flag_name.trim()) errors.push("flag_name is required.");
    if (!body.user_id.trim()) errors.push("user_id is required.");
    if (body.ttl_days != null && body.ttl_days <= 0) {
      errors.push("ttl_days must be greater than 0 when provided.");
    }
    return { valid: errors.length === 0, errors };
  }

  classifyFailure(
    failure: { meta: { status: number }; error: { error: string; detail?: unknown } }
  ):
    | "validation_error"
    | "not_found"
    | "insufficient_privileges"
    | "cannot_ban_superadmin"
    | "unknown" {
    if (failure.meta.status === 404) return "not_found";
    if (failure.meta.status === 403) return "insufficient_privileges";
    if (failure.meta.status === 422 || failure.meta.status === 400) {
      const message = `${failure.error.error} ${JSON.stringify(failure.error.detail ?? "")}`.toLowerCase();
      if (message.includes("cannot ban a superadmin")) return "cannot_ban_superadmin";
      return "validation_error";
    }
    return "unknown";
  }
}
