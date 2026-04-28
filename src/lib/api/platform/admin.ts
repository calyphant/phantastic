import type { ApiClient } from "../client";
import type { Tier } from "../types";

export class AdminApi {
  constructor(private client: ApiClient) {}

  users(query?: {
    search?: string;
    tier?: string;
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
}
