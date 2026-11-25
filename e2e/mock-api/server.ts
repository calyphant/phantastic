import { createServer, type IncomingMessage } from "node:http";
import { getResponse } from "msw";
import { handlers } from "./handlers.ts";
import { acceptUpgrade } from "./socket-hub.ts";

// A Node HTTP server that answers like the backend, from the msw handlers, and takes the workspace
// socket's upgrade (`socket-hub.ts`). Playwright starts it before the app (see
// `playwright.config.ts`) and the build's `VITE_API_URL` points here.

const PORT = Number(process.env.MOCK_API_PORT ?? 4174);

async function toRequest(incoming: IncomingMessage): Promise<Request> {
  const chunks: Buffer[] = [];
  for await (const chunk of incoming) chunks.push(chunk as Buffer);
  const body = chunks.length > 0 ? Buffer.concat(chunks) : undefined;
  const headers = new Headers();
  for (const [name, value] of Object.entries(incoming.headers)) {
    if (typeof value === "string") headers.set(name, value);
    else if (Array.isArray(value)) for (const v of value) headers.append(name, v);
  }
  return new Request(`http://localhost:${PORT}${incoming.url ?? "/"}`, {
    method: incoming.method,
    headers,
    body: incoming.method === "GET" || incoming.method === "HEAD" ? undefined : body,
  });
}

const LOG = process.env.MOCK_LOG === "1";

/** The workspace a socket token is scoped to, or `null` for one the backend would refuse. */
function workspaceOf(token: string): string | null {
  try {
    const claims = JSON.parse(Buffer.from(token.split(".")[1] ?? "", "base64url").toString()) as {
      workspace_id?: unknown;
      exp?: unknown;
    };
    const live = typeof claims.exp === "number" && claims.exp * 1000 > Date.now();
    return live && typeof claims.workspace_id === "string" ? claims.workspace_id : null;
  } catch {
    return null;
  }
}

const server = createServer(async (incoming, outgoing) => {
  if (LOG) console.log(`${Date.now()} ${incoming.method} ${incoming.url}`);
  try {
    const response =
      (await getResponse(handlers, await toRequest(incoming))) ??
      new Response(null, { status: 501 });
    outgoing.writeHead(response.status, Object.fromEntries(response.headers));
    outgoing.end(Buffer.from(await response.arrayBuffer()));
  } catch (error) {
    outgoing.writeHead(500, { "content-type": "application/json" });
    outgoing.end(JSON.stringify({ code: "mock_error", error: String(error) }));
  }
});
server.on("upgrade", (incoming, socket) => {
  if (LOG) console.log(`${Date.now()} UPGRADE ${incoming.url?.replace(/token=[^&]*/, "token=…")}`);
  if (!acceptUpgrade(incoming, socket, workspaceOf)) socket.destroy();
});
server.listen(PORT, () => console.log(`mock API on http://localhost:${PORT}`));
