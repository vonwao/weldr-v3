import { EventEmitter } from "node:events";
import { randomUUID } from "node:crypto";
import WebSocket from "ws";
import type {
  ConnectionState,
  SyncClientIncomingMessage,
  SyncClientOutgoingMessage,
  SyncClientOutgoingMessageInit
} from "./types.js";

export interface ReconnectConfig {
  initialDelayMs: number;
  maxDelayMs: number;
  multiplier: number;
  jitter: number;
  maxAttempts: number;
  offlineDelayMs: number;
}

export interface SyncClientOptions {
  protocolVersion?: string;
  reconnect?: Partial<ReconnectConfig>;
  webSocketFactory?: (url: string) => WebSocketLike;
  idFactory?: () => string;
  now?: () => Date;
  random?: () => number;
  logger?: Pick<Console, "warn" | "error">;
}

export interface WebSocketLike {
  readyState: number;
  send(data: string): void;
  close(code?: number, reason?: string): void;
  on(event: "open", listener: () => void): this;
  on(event: "message", listener: (data: WebSocket.RawData) => void): this;
  on(event: "close", listener: (code: number, reason: Buffer) => void): this;
  on(event: "error", listener: (error: Error) => void): this;
  removeAllListeners?: () => void;
}

const DEFAULT_RECONNECT: ReconnectConfig = {
  initialDelayMs: 1000,
  maxDelayMs: 30000,
  multiplier: 2,
  jitter: 0.3,
  maxAttempts: 10,
  offlineDelayMs: 60000
};

const WS_OPEN_STATE = 1;

export class SyncClient extends EventEmitter {
  private readonly protocolVersion: string;
  private readonly reconnectConfig: ReconnectConfig;
  private readonly webSocketFactory: (url: string) => WebSocketLike;
  private readonly idFactory: () => string;
  private readonly now: () => Date;
  private readonly random: () => number;
  private readonly logger?: Pick<Console, "warn" | "error">;

  private socket?: WebSocketLike;
  private baseUrl?: string;
  private token?: string;
  private shouldReconnect = false;
  private reconnectAttempts = 0;
  private reconnectTimer?: NodeJS.Timeout;
  private offlineTimer?: NodeJS.Timeout;
  private state: ConnectionState = "disconnected";
  private readonly pendingMessages: SyncClientOutgoingMessage[] = [];
  private readonly receiveCallbacks = new Set<
    (message: SyncClientIncomingMessage) => void
  >();

  constructor(options: SyncClientOptions = {}) {
    super();
    this.protocolVersion = options.protocolVersion ?? "1.0";
    this.reconnectConfig = { ...DEFAULT_RECONNECT, ...options.reconnect };
    this.webSocketFactory = options.webSocketFactory ?? ((url) => new WebSocket(url));
    this.idFactory = options.idFactory ?? randomUUID;
    this.now = options.now ?? (() => new Date());
    this.random = options.random ?? Math.random;
    this.logger = options.logger;
  }

  connect(url: string, token: string): WebSocketLike {
    this.baseUrl = url;
    this.token = token;
    this.shouldReconnect = true;
    this.reconnectAttempts = 0;
    this.clearReconnectTimers();

    return this.openSocket(false);
  }

  send(message: SyncClientOutgoingMessageInit | SyncClientOutgoingMessageInit[]): void {
    const messages = Array.isArray(message) ? message : [message];

    for (const entry of messages) {
      const prepared = this.prepareMessage(entry);
      if (this.socket && this.socket.readyState === WS_OPEN_STATE) {
        this.socket.send(JSON.stringify(prepared));
      } else {
        this.pendingMessages.push(prepared);
      }
    }
  }

  onReceive(callback: (message: SyncClientIncomingMessage) => void): void {
    this.receiveCallbacks.add(callback);
  }

  disconnect(): void {
    this.shouldReconnect = false;
    this.clearReconnectTimers();

    if (this.socket) {
      const socket = this.socket;
      this.socket = undefined;
      socket.removeAllListeners?.();
      socket.close();
    }

    this.setState("disconnected");
  }

  private openSocket(isReconnect: boolean): WebSocketLike {
    if (!this.baseUrl || !this.token) {
      throw new Error("SyncClient requires a URL and token to connect");
    }

    const url = this.buildUrl(this.baseUrl, this.token);

    try {
      this.socket = this.webSocketFactory(url);
    } catch (error) {
      this.logger?.error("Failed to create WebSocket", error);
      this.setState("error");
      this.scheduleReconnect();
      throw error;
    }

    this.attachSocketHandlers(this.socket);
    this.setState(isReconnect ? "reconnecting" : "connecting");
    return this.socket;
  }

  private attachSocketHandlers(socket: WebSocketLike): void {
    socket.on("open", () => {
      this.reconnectAttempts = 0;
      this.clearReconnectTimers();
      this.setState("connected");
      this.flushPending();
    });

    socket.on("message", (data) => {
      const text = this.normalizeMessageData(data);
      if (!text) {
        return;
      }

      try {
        const parsed = JSON.parse(text) as SyncClientIncomingMessage;
        for (const callback of this.receiveCallbacks) {
          callback(parsed);
        }
      } catch (error) {
        this.logger?.warn("Received invalid JSON from sync socket", error);
      }
    });

    socket.on("close", () => {
      if (this.socket === socket) {
        this.socket = undefined;
      }

      socket.removeAllListeners?.();

      if (!this.shouldReconnect) {
        this.setState("disconnected");
        return;
      }

      this.scheduleReconnect();
    });

    socket.on("error", (error) => {
      this.logger?.warn("WebSocket error", error);
      if (!this.shouldReconnect) {
        this.setState("error");
      }
    });
  }

  private scheduleReconnect(): void {
    if (!this.shouldReconnect) {
      return;
    }

    if (this.reconnectAttempts >= this.reconnectConfig.maxAttempts) {
      this.setState("offline");
      if (!this.offlineTimer) {
        this.offlineTimer = setTimeout(() => {
          this.offlineTimer = undefined;
          this.reconnectAttempts = 0;
          this.openSocket(true);
        }, this.reconnectConfig.offlineDelayMs);
      }
      return;
    }

    if (!this.reconnectTimer) {
      const delay = this.getReconnectDelay(this.reconnectAttempts);
      this.reconnectAttempts += 1;
      this.setState("reconnecting");
      this.reconnectTimer = setTimeout(() => {
        this.reconnectTimer = undefined;
        this.openSocket(true);
      }, delay);
    }
  }

  private getReconnectDelay(attempt: number): number {
    const baseDelay = Math.min(
      this.reconnectConfig.initialDelayMs *
        Math.pow(this.reconnectConfig.multiplier, attempt),
      this.reconnectConfig.maxDelayMs
    );

    const jitterRange = baseDelay * this.reconnectConfig.jitter;
    const jitter = jitterRange * (this.random() * 2 - 1);
    return Math.round(baseDelay + jitter);
  }

  private buildUrl(baseUrl: string, token: string): string {
    const url = new URL(baseUrl);
    url.searchParams.set("token", token);
    if (this.protocolVersion) {
      url.searchParams.set("protocol", this.protocolVersion);
    }
    return url.toString();
  }

  private prepareMessage(
    message: SyncClientOutgoingMessageInit
  ): SyncClientOutgoingMessage {
    return {
      ...message,
      id: message.id ?? this.idFactory(),
      ts: message.ts ?? this.now().toISOString()
    } as SyncClientOutgoingMessage;
  }

  private flushPending(): void {
    if (!this.socket || this.socket.readyState !== WS_OPEN_STATE) {
      return;
    }

    while (this.pendingMessages.length > 0) {
      const message = this.pendingMessages.shift();
      if (message) {
        this.socket.send(JSON.stringify(message));
      }
    }
  }

  private normalizeMessageData(data: WebSocket.RawData): string | undefined {
    if (typeof data === "string") {
      return data;
    }

    if (data instanceof ArrayBuffer) {
      return Buffer.from(data).toString("utf8");
    }

    if (Array.isArray(data)) {
      return Buffer.concat(data).toString("utf8");
    }

    if (Buffer.isBuffer(data)) {
      return data.toString("utf8");
    }

    return undefined;
  }

  private setState(state: ConnectionState): void {
    if (this.state === state) {
      return;
    }

    this.state = state;
    this.emit("status", state);
  }

  private clearReconnectTimers(): void {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = undefined;
    }

    if (this.offlineTimer) {
      clearTimeout(this.offlineTimer);
      this.offlineTimer = undefined;
    }
  }
}
