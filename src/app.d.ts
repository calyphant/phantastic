declare global {
  namespace App {
    interface PublicEnv {
      PUBLIC_API_BASE_URL: string;
    }

    interface Locals {
      accessToken: string | null;
      accountAccessToken: string | null;
      refreshToken: string | null;
      user: {
        id: string;
        email: string;
        full_name: string | null;
        tier: string;
        is_superadmin: boolean;
      } | null;
    }

    interface PageData {
      requestId?: string;
    }
  }
}

export {};
