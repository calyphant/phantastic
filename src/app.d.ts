// See https://svelte.dev/docs/kit/types#app.d.ts
declare global {
  namespace App {
    interface Platform {
      env: Env;
      ctx: ExecutionContext;
      caches: CacheStorage;
      cf?: IncomingRequestCfProperties;
    }
    namespace Superforms {
      type Message = import("#lib/features/auth/outcome.ts").FormMessage;
    }
    interface Locals {
      session: import("#lib/server/session.ts").Session;
    }
  }
}

export {};
