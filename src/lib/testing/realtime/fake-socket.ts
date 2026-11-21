import type { WorkspaceClientFrame, WorkspaceServerMessage } from "#lib/api/generated/types.gen.ts";

type CloseInit = { code: number; reason: string; wasClean: boolean };

/** Node has no `CloseEvent`; an `Event` carrying the same fields is what listeners read. */
function closeEvent(init: CloseInit): Event {
  return Object.assign(new Event("close"), init);
}

/**
 * A `WebSocket` stand-in a spec drives by hand. The code under test uses it through the standard
 * API (`send`, `close`, `onmessage`, `addEventListener`); the spec plays the server with `open()`,
 * `play()`, `serverClose()` and `failHandshake()`. Nothing touches the network.
 */
export class FakeSocket extends EventTarget {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSING = 2;
  static readonly CLOSED = 3;
  readonly CONNECTING = 0;
  readonly OPEN = 1;
  readonly CLOSING = 2;
  readonly CLOSED = 3;

  readyState = FakeSocket.CONNECTING;
  readonly url: string;
  readonly protocols: string[];
  binaryType: BinaryType = "blob";
  readonly bufferedAmount = 0;
  readonly extensions = "";
  readonly protocol = "";

  onopen: ((event: Event) => void) | null = null;
  onmessage: ((event: MessageEvent) => void) | null = null;
  onerror: ((event: Event) => void) | null = null;
  onclose: ((event: Event) => void) | null = null;

  /** Every frame the client sent, parsed when it is JSON. */
  readonly sent: unknown[] = [];
  /** The close the client asked for, if it did. */
  clientClose: { code?: number; reason?: string } | null = null;

  constructor(url: string | URL, protocols?: string | string[]) {
    super();
    this.url = String(url);
    this.protocols = protocols === undefined ? [] : [protocols].flat();
  }

  /** The client frames sent so far, typed by the generated `WorkspaceClientFrame`. */
  get sentFrames(): WorkspaceClientFrame[] {
    return this.sent as WorkspaceClientFrame[];
  }

  send(data: string): void {
    if (this.readyState !== FakeSocket.OPEN) {
      throw new DOMException("send() before the socket opened", "InvalidStateError");
    }
    try {
      this.sent.push(JSON.parse(data));
    } catch {
      this.sent.push(data);
    }
  }

  /** The client's own close, as the browser does it: recorded, then a clean close event. */
  close(code?: number, reason?: string): void {
    if (this.readyState === FakeSocket.CLOSING || this.readyState === FakeSocket.CLOSED) return;
    this.clientClose = { code, reason };
    this.finish({ code: code ?? 1005, reason: reason ?? "", wasClean: true });
  }

  /** Server side: complete the handshake. */
  open(): void {
    this.expect(FakeSocket.CONNECTING, "open()");
    this.readyState = FakeSocket.OPEN;
    this.emit(new Event("open"), this.onopen);
  }

  /** Server side: send one frame, an object as JSON or a raw string as it is (for bad frames). */
  play(frame: WorkspaceServerMessage | Record<string, unknown> | string): void {
    this.expect(FakeSocket.OPEN, "play()");
    const data = typeof frame === "string" ? frame : JSON.stringify(frame);
    this.emit(new MessageEvent("message", { data }), this.onmessage);
  }

  /** Server side: close the connection with a code, such as `4003` or `4009`. */
  serverClose(code: number, reason = ""): void {
    this.expect(FakeSocket.OPEN, "serverClose()");
    this.finish({ code, reason, wasClean: true });
  }

  /** Server side: refuse the upgrade, which a browser reports as an error and then a 1006 close. */
  failHandshake(): void {
    this.expect(FakeSocket.CONNECTING, "failHandshake()");
    this.emit(new Event("error"), this.onerror);
    this.finish({ code: 1006, reason: "", wasClean: false });
  }

  private finish(init: CloseInit): void {
    this.readyState = FakeSocket.CLOSED;
    this.emit(closeEvent(init), this.onclose);
  }

  private emit<E extends Event>(event: E, handler: ((event: E) => void) | null): void {
    handler?.call(this, event);
    this.dispatchEvent(event);
  }

  private expect(state: number, action: string): void {
    if (this.readyState !== state) {
      throw new Error(`FakeSocket.${action} in readyState ${this.readyState}, expected ${state}`);
    }
  }
}

/**
 * A factory for the code under test (`(url, protocols) => WebSocket`) that keeps every socket it
 * made, so a spec can drive the latest one and count reconnects.
 */
export function fakeSockets(): {
  connect: (url: string | URL, protocols?: string | string[]) => WebSocket;
  all: FakeSocket[];
  latest: () => FakeSocket;
} {
  const all: FakeSocket[] = [];
  return {
    all,
    connect(url, protocols) {
      const socket = new FakeSocket(url, protocols);
      all.push(socket);
      return socket as unknown as WebSocket;
    },
    latest() {
      const socket = all.at(-1);
      if (!socket) throw new Error("no socket was opened");
      return socket;
    },
  };
}
