import { EventEmitter } from "node:events";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SyncClient } from "./SyncClient.js";

class FakeWebSocket extends EventEmitter {
  static readonly OPEN = 1;
  static readonly CLOSED = 3;
  static readonly CONNECTING = 0;

  readonly url: string;
  readyState = FakeWebSocket.CONNECTING;
  readonly sent: string[] = [];

  constructor(url: string) {
    super();
    this.url = url;
  }

  open(): void {
    this.readyState = FakeWebSocket.OPEN;
    this.emit("open");
  }

  send(data: string): void {
    this.sent.push(data);
  }

  close(): void {
    this.readyState = FakeWebSocket.CLOSED;
    this.emit("close", 1000, Buffer.from(""));
  }
}

describe("SyncClient", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("connects with token and protocol query params", () => {
    const sockets: FakeWebSocket[] = [];

    const client = new SyncClient({
      webSocketFactory: (url) => {
        const socket = new FakeWebSocket(url);
        sockets.push(socket);
        return socket;
      }
    });

    const statuses: string[] = [];
    client.on("status", (status) => statuses.push(status));

    client.connect("wss://sync.weldr.dev/v1/ws", "token-123");

    expect(sockets).toHaveLength(1);
    expect(sockets[0].url).toContain("token=token-123");
    expect(sockets[0].url).toContain("protocol=1.0");
    expect(statuses).toEqual(["connecting"]);

    sockets[0].open();
    expect(statuses).toContain("connected");
  });

  it("queues outgoing messages until the socket opens", () => {
    const socket = new FakeWebSocket("wss://example.test");
    const now = new Date("2026-02-03T12:00:00.000Z");

    const client = new SyncClient({
      webSocketFactory: () => socket,
      now: () => now,
      idFactory: () => "msg-1"
    });

    client.connect("wss://sync.weldr.dev/v1/ws", "token");
    client.send({ type: "ping" });

    expect(socket.sent).toHaveLength(0);

    socket.open();
    expect(socket.sent).toHaveLength(1);

    const parsed = JSON.parse(socket.sent[0]) as { id: string; ts: string };
    expect(parsed.id).toBe("msg-1");
    expect(parsed.ts).toBe(now.toISOString());
  });

  it("notifies receive callbacks with parsed messages", () => {
    const socket = new FakeWebSocket("wss://example.test");
    const client = new SyncClient({ webSocketFactory: () => socket });

    const received: string[] = [];
    client.onReceive((message) => received.push(message.type));

    client.connect("wss://sync.weldr.dev/v1/ws", "token");
    socket.open();

    socket.emit(
      "message",
      JSON.stringify({ type: "pong", id: "1", ts: "2026-02-03T12:00:00Z" })
    );

    expect(received).toEqual(["pong"]);
  });

  it("reconnects with backoff when the socket closes", () => {
    vi.useFakeTimers();

    const sockets: FakeWebSocket[] = [];
    const client = new SyncClient({
      webSocketFactory: (url) => {
        const socket = new FakeWebSocket(url);
        sockets.push(socket);
        return socket;
      },
      reconnect: {
        initialDelayMs: 500,
        maxDelayMs: 500,
        multiplier: 2,
        jitter: 0,
        maxAttempts: 2,
        offlineDelayMs: 60000
      }
    });

    client.connect("wss://sync.weldr.dev/v1/ws", "token");
    sockets[0].open();
    sockets[0].close();

    expect(sockets).toHaveLength(1);

    vi.advanceTimersByTime(499);
    expect(sockets).toHaveLength(1);

    vi.advanceTimersByTime(1);
    expect(sockets).toHaveLength(2);
  });

  it("stops reconnecting after disconnect", () => {
    vi.useFakeTimers();

    const sockets: FakeWebSocket[] = [];
    const client = new SyncClient({
      webSocketFactory: (url) => {
        const socket = new FakeWebSocket(url);
        sockets.push(socket);
        return socket;
      },
      reconnect: {
        initialDelayMs: 200,
        maxDelayMs: 200,
        multiplier: 2,
        jitter: 0,
        maxAttempts: 2,
        offlineDelayMs: 60000
      }
    });

    client.connect("wss://sync.weldr.dev/v1/ws", "token");
    sockets[0].open();
    client.disconnect();

    sockets[0].close();
    vi.advanceTimersByTime(500);

    expect(sockets).toHaveLength(1);
  });
});
