import { AuthApi } from "./iam/auth";
import { TeamsApi } from "./iam/teams";
import { UsersApi } from "./iam/users";
import { AiApi } from "./ai/ai";
import { ApiClient, type ApiClientOptions } from "./client";

export interface CalyphantApi {
  ai: AiApi;
  iam: {
    auth: AuthApi;
    teams: TeamsApi;
    users: UsersApi;
  };
}

export function createCalyphantApi(options: ApiClientOptions = {}): CalyphantApi {
  const client = new ApiClient(options);
  return {
    ai: new AiApi(client),
    iam: {
      auth: new AuthApi(client),
      teams: new TeamsApi(client),
      users: new UsersApi(client),
    },
  };
}

export { ApiClient, AiApi, AuthApi, TeamsApi, UsersApi };
export type { ApiClientOptions };
export * from "./types";
