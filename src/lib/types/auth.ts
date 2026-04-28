export interface TokenPair {
  access_token: string;
  refresh_token: string;
  token_type: "bearer";
}

export interface LoginRequest {
  email: string;
  password: string;
}

export interface RegisterRequest extends LoginRequest {
  full_name?: string;
}

export interface WorkspaceSummary {
  id: string;
  name: string;
  slug: string;
  billing_tier: string;
  role: "owner" | "admin" | "editor" | "viewer";
  created_at: string;
}
