import { describe, expect, it } from "vitest";
import { frame } from "../api/handlers";
import { FakeSocket, fakeSockets } from "./fake-socket";

const workspaceId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

function record(socket: WebSocket): string[] {
  const log: string[] = [];
  socket.onopen = () => log.push("open");
  socket.onmessage = (event) => log.push(`message ${event.data}`);
  socket.onerror = () => log.push("error");
  socket.addEventListener("close", (event) => {
    const { code, wasClean } = event as CloseEvent;
    log.push(`close ${code} ${wasClean}`);
  });
  return log;
}

describe("FakeSocket", () => {
  it("opens, plays frames to the client and records what it sends", () => {
    const sockets = fakeSockets();
    const socket = sockets.connect(`ws://localhost/api/ws/${workspaceId}`);
    const log = record(socket);
    sockets.latest().open();
    sockets
      .latest()
      .play(frame("member_joined", { entity_id: "u1", workspace_id: workspaceId, role: "editor" }));
    sockets.latest().play({ type: "ping" });
    socket.send(JSON.stringify({ type: "pong" }));
    expect(socket.readyState).toBe(FakeSocket.OPEN);
    expect(log).toEqual([
      "open",
      expect.stringMatching(/^message \{.*"event":"member_joined"/),
      'message {"type":"ping"}',
    ]);
    expect(sockets.latest().sentFrames).toEqual([{ type: "pong" }]);
  });

  it("closes from the server side with the given code", () => {
    const sockets = fakeSockets();
    const log = record(sockets.connect("ws://localhost/x"));
    sockets.latest().open();
    sockets.latest().serverClose(4009, "refresh");
    expect(log).toEqual(["open", "close 4009 true"]);
    expect(sockets.latest().readyState).toBe(FakeSocket.CLOSED);
  });

  it("records the client's own close once", () => {
    const sockets = fakeSockets();
    const socket = sockets.connect("ws://localhost/x");
    const log = record(socket);
    sockets.latest().open();
    socket.close(1000, "bye");
    socket.close(1000, "again");
    expect(sockets.latest().clientClose).toEqual({ code: 1000, reason: "bye" });
    expect(log).toEqual(["open", "close 1000 true"]);
  });

  it("fails the handshake as a browser reports it: error, then an unclean 1006 close", () => {
    const sockets = fakeSockets();
    const log = record(sockets.connect("ws://localhost/x"));
    sockets.latest().failHandshake();
    expect(log).toEqual(["error", "close 1006 false"]);
  });

  it("refuses to send before open, and refuses driver calls in the wrong state", () => {
    const sockets = fakeSockets();
    const socket = sockets.connect("ws://localhost/x");
    expect(() => socket.send("{}")).toThrow(/before the socket opened/);
    expect(() => sockets.latest().play({ type: "ping" })).toThrow(/play\(\)/);
    sockets.latest().open();
    expect(() => sockets.latest().open()).toThrow(/open\(\)/);
  });

  it("keeps every socket it made, for counting reconnects", () => {
    const sockets = fakeSockets();
    expect(() => sockets.latest()).toThrow(/no socket/);
    sockets.connect("ws://localhost/a");
    sockets.connect("ws://localhost/b", ["v1"]);
    expect(sockets.all.map((socket) => [socket.url, socket.protocols])).toEqual([
      ["ws://localhost/a", []],
      ["ws://localhost/b", ["v1"]],
    ]);
  });
});
