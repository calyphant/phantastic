import { createHash } from "node:crypto";
import type { IncomingMessage } from "node:http";
import type { Duplex } from "node:stream";

// The workspace event socket (`GET /teams/workspaces/{id}/ws?token=`), enough of RFC 6455 for
// e2e: the handshake, unmasked text and close frames out, masked frames in. The console's bridge
// (`src/routes/api/ws/[workspaceId]`) forwards the browser's upgrade here, so a test can push a
// `WorkspaceEvent` through the real path (bridge, `WorkspaceSocket`, dispatcher) with
// `POST /__mock/ws/emit` and read what the browser sent back with `GET /__mock/ws/{id}`.

const GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";
const PATH = /^\/api\/v1\/teams\/workspaces\/([^/]+)\/ws$/;

interface Peer {
  workspaceId: string;
  socket: Duplex;
  /** Text frames the browser sent, parsed (only `{ "type": "pong" }` is expected). */
  received: unknown[];
}

const peers = new Set<Peer>();

function frame(opcode: number, payload: Buffer): Buffer {
  const length = payload.length;
  const head =
    length < 126
      ? Buffer.from([0x80 | opcode, length])
      : length < 65_536
        ? Buffer.from([0x80 | opcode, 126, length >> 8, length & 0xff])
        : (() => {
            const big = Buffer.alloc(10);
            big[0] = 0x80 | opcode;
            big[1] = 127;
            big.writeBigUInt64BE(BigInt(length), 2);
            return big;
          })();
  return Buffer.concat([head, payload]);
}

const closeFrame = (code: number) => {
  const payload = Buffer.alloc(2);
  payload.writeUInt16BE(code);
  return frame(0x8, payload);
};

/** Read the browser's frames (always masked, never fragmented by Chromium for these sizes). */
function read(peer: Peer, buffer: Buffer): Buffer {
  let rest = buffer;
  while (rest.length >= 2) {
    const opcode = rest[0] & 0x0f;
    let length = rest[1] & 0x7f;
    let offset = 2;
    if (length === 126) {
      if (rest.length < 4) break;
      length = rest.readUInt16BE(2);
      offset = 4;
    } else if (length === 127) {
      if (rest.length < 10) break;
      length = Number(rest.readBigUInt64BE(2));
      offset = 10;
    }
    const masked = (rest[1] & 0x80) !== 0;
    const end = offset + (masked ? 4 : 0) + length;
    if (rest.length < end) break;
    const mask = masked ? rest.subarray(offset, offset + 4) : null;
    const payload = Buffer.from(rest.subarray(end - length, end));
    if (mask) for (let i = 0; i < payload.length; i += 1) payload[i] ^= mask[i % 4];
    rest = rest.subarray(end);
    if (opcode === 0x1) {
      try {
        peer.received.push(JSON.parse(payload.toString("utf8")));
      } catch {
        peer.received.push(payload.toString("utf8"));
      }
    } else if (opcode === 0x8) {
      // The browser closed: answer the close and drop the peer.
      peer.socket.end(frame(0x8, payload.subarray(0, 2)));
      peers.delete(peer);
    } else if (opcode === 0x9) {
      peer.socket.write(frame(0xa, payload));
    }
  }
  return rest;
}

/**
 * Take an HTTP upgrade for the workspace socket. `workspaceOf` reads the token's workspace (or
 * `null` for a token the backend would refuse); a refusal fails the handshake with 403, as the
 * backend does before accepting. Returns `false` for any other path.
 */
export function acceptUpgrade(
  request: IncomingMessage,
  socket: Duplex,
  workspaceOf: (token: string) => string | null
): boolean {
  const url = new URL(request.url ?? "/", "http://localhost");
  const match = PATH.exec(url.pathname);
  if (!match) return false;
  const workspaceId = decodeURIComponent(match[1]);
  const token = url.searchParams.get("token") ?? "";
  const key = request.headers["sec-websocket-key"];
  if (typeof key !== "string" || workspaceOf(token) !== workspaceId) {
    socket.end("HTTP/1.1 403 Forbidden\r\nconnection: close\r\ncontent-length: 0\r\n\r\n");
    return true;
  }
  const accept = createHash("sha1")
    .update(key + GUID)
    .digest("base64");
  socket.write(
    "HTTP/1.1 101 Switching Protocols\r\n" +
      "upgrade: websocket\r\nconnection: Upgrade\r\n" +
      `sec-websocket-accept: ${accept}\r\n\r\n`
  );
  const peer: Peer = { workspaceId, socket, received: [] };
  peers.add(peer);
  let pending: Buffer = Buffer.alloc(0);
  socket.on("data", (chunk: Buffer) => {
    pending = read(peer, Buffer.concat([pending, chunk]));
  });
  const drop = () => peers.delete(peer);
  socket.on("close", drop);
  socket.on("error", drop);
  return true;
}

const of = (workspaceId: string) => [...peers].filter((peer) => peer.workspaceId === workspaceId);

/** Send one frame (an event or a control frame) to every open socket of the workspace. */
export function emit(workspaceId: string, value: unknown): number {
  const out = frame(0x1, Buffer.from(JSON.stringify(value), "utf8"));
  const open = of(workspaceId);
  for (const peer of open) peer.socket.write(out);
  return open.length;
}

/** Close every socket of the workspace with `code`, as the backend does on revoked access. */
export function closeAll(workspaceId: string, code: number): number {
  const open = of(workspaceId);
  for (const peer of open) {
    peer.socket.end(closeFrame(code));
    peers.delete(peer);
  }
  return open.length;
}

/**
 * Drop every socket, on `POST /__mock/reset`. A page from the previous test can keep its socket
 * open past the test's end, and while it is in the hub a test's "the socket is open" wait passes
 * before its own page has connected, so the frame it emits goes to the old page.
 */
export function dropAll(): void {
  for (const peer of peers) peer.socket.destroy();
  peers.clear();
}

/** The open sockets of a workspace and what their browsers sent. */
export const snapshot = (workspaceId: string) => {
  const open = of(workspaceId);
  return { open: open.length, received: open.flatMap((peer) => peer.received) };
};
