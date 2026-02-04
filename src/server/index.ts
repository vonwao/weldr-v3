import { WebSocketServer, type WebSocket } from "ws";
import { URL } from "node:url";
import { Store } from "./store.js";
import { handleAuth, handleMessage, handleDisconnect } from "./handlers.js";
import { ServerDatabase, DEFAULT_DB_PATH } from "./db.js";
import { isTokenValid, resolveAuthKeys, type ServerAuthConfig } from "./auth.js";

export interface MockServerOptions {
  port?: number;
  host?: string;
  dbPath?: string;
  auth?: ServerAuthConfig;
}

export class MockSyncServer {
  private wss: WebSocketServer | null = null;
  private store: Store;
  private db: ServerDatabase | null = null;
  private port: number;
  private host: string;
  private dbPath: string;
  private authKeys: string[];

  constructor(options: MockServerOptions = {}) {
    this.port = options.port ?? 8080;
    this.host = options.host ?? "localhost";
    this.dbPath = options.dbPath ?? process.env.WELDR_DB_PATH ?? DEFAULT_DB_PATH;
    this.store = new Store();
    this.authKeys = resolveAuthKeys(options.auth);
  }

  start(): Promise<void> {
    return new Promise((resolve, reject) => {
      try {
        this.db = new ServerDatabase({ path: this.dbPath });
        this.db.migrate();
        this.store.attachDatabase(this.db);

        this.wss = new WebSocketServer({
          port: this.port,
          host: this.host,
        });

        this.wss.on("listening", () => {
          console.log(`Mock sync server listening on ws://${this.host}:${this.port}`);
          resolve();
        });

        this.wss.on("error", (error) => {
          console.error("WebSocket server error:", error);
          reject(error);
        });

        this.wss.on("connection", (socket, request) => {
          this.handleConnection(socket, request.url ?? "");
        });
      } catch (error) {
        reject(error);
      }
    });
  }

  private handleConnection(socket: WebSocket, urlPath: string): void {
    const token = this.extractToken(urlPath);

    if (!token || !isTokenValid(token, this.authKeys)) {
      socket.close(4003, "Invalid token");
      return;
    }

    const client = handleAuth(socket, this.store, token);
    if (!client) {
      socket.close(4002, "Authentication failed");
      return;
    }

    socket.on("message", (data) => {
      const message = data.toString();
      handleMessage(socket, this.store, message);
    });

    socket.on("close", () => {
      handleDisconnect(socket, this.store);
    });

    socket.on("error", (error) => {
      console.error(`Client error [${client.id}]:`, error.message);
      handleDisconnect(socket, this.store);
    });
  }

  private extractToken(urlPath: string): string | null {
    try {
      const url = new URL(urlPath, `http://${this.host}`);
      return url.searchParams.get("token");
    } catch {
      return null;
    }
  }

  stop(): Promise<void> {
    return new Promise((resolve) => {
      if (!this.wss) {
        resolve();
        return;
      }

      for (const client of this.wss.clients) {
        client.close(1001, "Server shutting down");
      }

      this.wss.close(() => {
        this.store.clear();
        this.db?.close();
        this.db = null;
        this.wss = null;
        console.log("Mock sync server stopped");
        resolve();
      });
    });
  }

  getStore(): Store {
    return this.store;
  }

  getStats(): { clientCount: number; projectCount: number; totalChanges: number } {
    return this.store.getStats();
  }

  getUrl(): string {
    return `ws://${this.host}:${this.port}`;
  }
}

export { Store } from "./store.js";
export type { ConnectedClient, ProjectState } from "./store.js";

if (import.meta.url === `file://${process.argv[1]}`) {
  const server = new MockSyncServer({ port: 8080 });

  server.start().catch((error) => {
    console.error("Failed to start server:", error);
    process.exit(1);
  });

  process.on("SIGINT", async () => {
    console.log("\nShutting down...");
    await server.stop();
    process.exit(0);
  });

  process.on("SIGTERM", async () => {
    await server.stop();
    process.exit(0);
  });
}
