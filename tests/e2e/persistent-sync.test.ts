import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ServerDatabase } from "../../src/server/db.js";
import { MockSyncServer } from "../../src/server/index.js";
import { SyncClient } from "../../src/sync/SyncClient.js";
import type { ReconnectConfig } from "../../src/sync/SyncClient.js";
import type {
  AuthOk,
  SyncChange,
  SyncClientIncomingMessage,
  SyncPush,
  SyncResponse
} from "../../src/sync/types.js";

const AUTH_KEYS = [
  "token-client-a",
  "token-client-b",
  "token-restart-a",
  "token-restart-b",
  "token-concurrent-a",
  "token-concurrent-b",
  "token-verify-a",
  "token-verify-b",
  "token-multi-restart"
];

const TEST_RECONNECT: Partial<ReconnectConfig> = {
  initialDelayMs: 20,
  maxDelayMs: 200,
  multiplier: 2,
  jitter: 0,
  maxAttempts: 5,
  offlineDelayMs: 200
};

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function randomPort(): number {
  return 9000 + Math.floor(Math.random() * 1000);
}

function createClient(): SyncClient {
  return new SyncClient({ reconnect: TEST_RECONNECT });
}

function createTestChange(overrides: Partial<SyncChange> = {}): SyncChange {
  return {
    change_id: randomUUID(),
    parent_ids: [],
    description: "Test change",
    author: "test-user",
    bundle: Buffer.from("test-diff-content").toString("base64"),
    bundle_format: "jj-v1",
    ...overrides
  };
}

function waitForMessage<T extends SyncClientIncomingMessage>(
  client: SyncClient,
  type: T["type"],
  timeoutMs = 5000
): Promise<T> {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      reject(new Error(`Timeout waiting for message type: ${type}`));
    }, timeoutMs);

    const handler = (message: SyncClientIncomingMessage) => {
      if (message.type === type) {
        clearTimeout(timeout);
        resolve(message as T);
      }
    };

    client.onReceive(handler);
  });
}

function waitForPushCount(
  client: SyncClient,
  projectId: string,
  expected: number,
  timeoutMs = 5000
): Promise<SyncPush[]> {
  return new Promise((resolve, reject) => {
    const received: SyncPush[] = [];
    const timeout = setTimeout(() => {
      reject(
        new Error(
          `Timeout waiting for ${expected} pushes, received ${received.length}`
        )
      );
    }, timeoutMs);

    const handler = (message: SyncClientIncomingMessage) => {
      if (message.type === "sync_push" && message.project_id === projectId) {
        received.push(message as SyncPush);
        if (received.length === expected) {
          clearTimeout(timeout);
          resolve(received);
        }
      }
    };

    client.onReceive(handler);
  });
}

async function createTempDbPath(): Promise<{ dir: string; dbPath: string }> {
  const dir = await mkdtemp(join(tmpdir(), "weldr-e2e-"));
  return { dir, dbPath: join(dir, "weldr-server.db") };
}

async function connectAndSubscribe(
  client: SyncClient,
  serverUrl: string,
  token: string,
  projectId: string
): Promise<void> {
  const authReady = waitForMessage<AuthOk>(client, "auth_ok");
  client.connect(serverUrl, token);
  await authReady;
  client.send({ type: "subscribe", project_id: projectId });
}

describe("E2E: Two-client sync with persistence", () => {
  let tempDir: string;
  let dbPath: string;
  let port: number;
  let server: MockSyncServer;
  let clientA: SyncClient;
  let clientB: SyncClient;

  beforeEach(async () => {
    const temp = await createTempDbPath();
    tempDir = temp.dir;
    dbPath = temp.dbPath;
    port = randomPort();

    server = new MockSyncServer({
      port,
      host: "localhost",
      dbPath,
      auth: { keys: AUTH_KEYS }
    });
    await server.start();

    clientA = createClient();
    clientB = createClient();
  });

  afterEach(async () => {
    clientA.disconnect();
    clientB.disconnect();
    await server.stop();
    await rm(tempDir, { recursive: true, force: true });
  });

  describe("Full integration: server restart with data persistence", () => {
    it("Client A connects, makes changes, server restarts, Client B receives A's changes", async () => {
      const projectId = "persistent-project-1";
      let newServer: MockSyncServer | null = null;

      try {
        // Step 1: Client A connects and makes changes
        await connectAndSubscribe(clientA, server.getUrl(), "token-client-a", projectId);
        await delay(50);

        const changeFromA = createTestChange({
          description: "Change from Client A before restart",
          author: "user-a"
        });

        clientA.send({
          type: "sync_request",
          project_id: projectId,
          change: changeFromA,
          client_state: { head_change_id: "", last_sync_id: "" },
          device_id: "device-a"
        });

        const responseA = await waitForMessage<SyncResponse>(clientA, "sync_response");
        expect(responseA.status).toBe("accepted");
        expect(responseA.result?.new_head_change_id).toBe(changeFromA.change_id);

        // Verify server has the change before restart
        expect(server.getStats().totalChanges).toBe(1);

        // Step 2: Stop the server (simulating restart)
        clientA.disconnect();
        await server.stop();

        // Step 3: Start a new server with the same database
        newServer = new MockSyncServer({
          port,
          host: "localhost",
          dbPath,
          auth: { keys: AUTH_KEYS }
        });
        await newServer.start();

        // Step 4: Client B connects and subscribes
        await connectAndSubscribe(clientB, newServer.getUrl(), "token-client-b", projectId);
        await delay(50);

        // Step 5: Verify new server has the persisted change
        expect(newServer.getStats().totalChanges).toBe(1);

        const persistedChanges = newServer.getStore().getProjectChanges(projectId);
        expect(persistedChanges.length).toBe(1);
        expect(persistedChanges[0].change_id).toBe(changeFromA.change_id);
        expect(persistedChanges[0].description).toBe("Change from Client A before restart");
        expect(persistedChanges[0].author).toBe("user-a");

        // Step 6: Client B can make a new change that builds on the persisted one
        const changeFromB = createTestChange({
          description: "Change from Client B after restart",
          author: "user-b",
          parent_ids: [changeFromA.change_id]
        });

        clientB.send({
          type: "sync_request",
          project_id: projectId,
          change: changeFromB,
          client_state: { head_change_id: changeFromA.change_id, last_sync_id: "" },
          device_id: "device-b"
        });

        const responseB = await waitForMessage<SyncResponse>(clientB, "sync_response");
        expect(responseB.status).toBe("accepted");
        expect(responseB.result?.new_head_change_id).toBe(changeFromB.change_id);

        // Verify server now has both changes
        expect(newServer.getStats().totalChanges).toBe(2);
      } finally {
        clientB.disconnect();
        if (newServer) {
          await newServer.stop();
        }
      }
    });

    it("Both clients make changes after restart, verify bidirectional sync", async () => {
      const projectId = "persistent-project-2";
      let restartedServer: MockSyncServer | null = null;
      let clientANew: SyncClient | null = null;
      let clientBNew: SyncClient | null = null;

      try {
        // Phase 1: Client A makes initial changes
        await connectAndSubscribe(clientA, server.getUrl(), "token-restart-a", projectId);
        await delay(50);

        const initialChange = createTestChange({
          description: "Initial change from A",
          author: "user-a"
        });

        clientA.send({
          type: "sync_request",
          project_id: projectId,
          change: initialChange,
          client_state: { head_change_id: "", last_sync_id: "" },
          device_id: "device-a"
        });

        await waitForMessage<SyncResponse>(clientA, "sync_response");

        // Server restart
        clientA.disconnect();
        await server.stop();

        restartedServer = new MockSyncServer({
          port,
          host: "localhost",
          dbPath,
          auth: { keys: AUTH_KEYS }
        });
        await restartedServer.start();

        // Phase 2: Both clients connect after restart
        clientANew = createClient();
        clientBNew = createClient();

        await connectAndSubscribe(clientANew, restartedServer.getUrl(), "token-restart-a", projectId);
        await connectAndSubscribe(clientBNew, restartedServer.getUrl(), "token-restart-b", projectId);
        await delay(50);

        // Verify server has persisted the initial change
        expect(restartedServer.getStats().totalChanges).toBe(1);

        // Set up push collectors for new changes
        const pushesA: SyncPush[] = [];
        const pushesB: SyncPush[] = [];

        clientANew.onReceive((msg) => {
          if (msg.type === "sync_push" && msg.project_id === projectId) {
            pushesA.push(msg as SyncPush);
          }
        });

        clientBNew.onReceive((msg) => {
          if (msg.type === "sync_push" && msg.project_id === projectId) {
            pushesB.push(msg as SyncPush);
          }
        });

        // Client A makes a new change
        const changeFromA = createTestChange({
          description: "New change from A after restart",
          author: "user-a",
          parent_ids: [initialChange.change_id]
        });

        const pushPromiseB1 = waitForMessage<SyncPush>(clientBNew, "sync_push");

        clientANew.send({
          type: "sync_request",
          project_id: projectId,
          change: changeFromA,
          client_state: { head_change_id: initialChange.change_id, last_sync_id: "" },
          device_id: "device-a"
        });

        await waitForMessage<SyncResponse>(clientANew, "sync_response");
        const pushB1 = await pushPromiseB1;
        expect(pushB1.change.description).toBe("New change from A after restart");

        // Client B makes a change
        const changeFromB = createTestChange({
          description: "Change from B after restart",
          author: "user-b",
          parent_ids: [changeFromA.change_id]
        });

        const pushPromiseA1 = waitForMessage<SyncPush>(clientANew, "sync_push");

        clientBNew.send({
          type: "sync_request",
          project_id: projectId,
          change: changeFromB,
          client_state: { head_change_id: changeFromA.change_id, last_sync_id: "" },
          device_id: "device-b"
        });

        await waitForMessage<SyncResponse>(clientBNew, "sync_response");
        const pushA1 = await pushPromiseA1;
        expect(pushA1.change.description).toBe("Change from B after restart");

        // Verify server has all 3 changes
        expect(restartedServer.getStats().totalChanges).toBe(3);
      } finally {
        if (clientANew) clientANew.disconnect();
        if (clientBNew) clientBNew.disconnect();
        if (restartedServer) await restartedServer.stop();
      }
    });

    it("Verifies SQLite has all changes after full sync cycle", async () => {
      const projectId = "persistent-project-sqlite-verify";

      // Connect both clients
      await connectAndSubscribe(clientA, server.getUrl(), "token-verify-a", projectId);
      await connectAndSubscribe(clientB, server.getUrl(), "token-verify-b", projectId);
      await delay(50);

      // Create a chain of changes from both clients
      const changes: SyncChange[] = [];

      // Client A: Change 1
      const change1 = createTestChange({
        description: "Change 1 from A",
        author: "user-a"
      });
      changes.push(change1);

      const pushPromiseB1 = waitForMessage<SyncPush>(clientB, "sync_push");
      clientA.send({
        type: "sync_request",
        project_id: projectId,
        change: change1,
        client_state: { head_change_id: "", last_sync_id: "" },
        device_id: "device-a"
      });
      await waitForMessage<SyncResponse>(clientA, "sync_response");
      await pushPromiseB1;

      // Client B: Change 2
      const change2 = createTestChange({
        description: "Change 2 from B",
        author: "user-b",
        parent_ids: [change1.change_id]
      });
      changes.push(change2);

      const pushPromiseA1 = waitForMessage<SyncPush>(clientA, "sync_push");
      clientB.send({
        type: "sync_request",
        project_id: projectId,
        change: change2,
        client_state: { head_change_id: change1.change_id, last_sync_id: "" },
        device_id: "device-b"
      });
      await waitForMessage<SyncResponse>(clientB, "sync_response");
      await pushPromiseA1;

      // Client A: Change 3
      const change3 = createTestChange({
        description: "Change 3 from A",
        author: "user-a",
        parent_ids: [change2.change_id]
      });
      changes.push(change3);

      const pushPromiseB2 = waitForMessage<SyncPush>(clientB, "sync_push");
      clientA.send({
        type: "sync_request",
        project_id: projectId,
        change: change3,
        client_state: { head_change_id: change2.change_id, last_sync_id: "" },
        device_id: "device-a"
      });
      await waitForMessage<SyncResponse>(clientA, "sync_response");
      await pushPromiseB2;

      // Client B: Change 4
      const change4 = createTestChange({
        description: "Change 4 from B",
        author: "user-b",
        parent_ids: [change3.change_id]
      });
      changes.push(change4);

      const pushPromiseA2 = waitForMessage<SyncPush>(clientA, "sync_push");
      clientB.send({
        type: "sync_request",
        project_id: projectId,
        change: change4,
        client_state: { head_change_id: change3.change_id, last_sync_id: "" },
        device_id: "device-b"
      });
      await waitForMessage<SyncResponse>(clientB, "sync_response");
      await pushPromiseA2;

      // Client A: Change 5
      const change5 = createTestChange({
        description: "Change 5 from A",
        author: "user-a",
        parent_ids: [change4.change_id]
      });
      changes.push(change5);

      const pushPromiseB3 = waitForMessage<SyncPush>(clientB, "sync_push");
      clientA.send({
        type: "sync_request",
        project_id: projectId,
        change: change5,
        client_state: { head_change_id: change4.change_id, last_sync_id: "" },
        device_id: "device-a"
      });
      await waitForMessage<SyncResponse>(clientA, "sync_response");
      await pushPromiseB3;

      // Verify server in-memory state
      expect(server.getStats().totalChanges).toBe(5);

      // Stop server to ensure all data is flushed
      clientA.disconnect();
      clientB.disconnect();
      await server.stop();

      // Directly query SQLite to verify persistence
      const db = new ServerDatabase({ path: dbPath });
      db.migrate();

      try {
        // Verify projects table
        const projects = db.listProjects();
        expect(projects.length).toBe(1);
        expect(projects[0].id).toBe(projectId);
        expect(projects[0].head_change_id).toBe(change5.change_id);

        // Verify changes table
        const dbChanges = db.listChanges(projectId);
        expect(dbChanges.length).toBe(5);

        // Verify each change is present with correct data
        const dbChangeIds = new Set(dbChanges.map((c) => c.change_id));
        for (const change of changes) {
          expect(dbChangeIds.has(change.change_id)).toBe(true);
        }

        // Verify change order (should be ordered by timestamp)
        const dbDescriptions = dbChanges.map((c) => c.message);
        expect(dbDescriptions).toEqual([
          "Change 1 from A",
          "Change 2 from B",
          "Change 3 from A",
          "Change 4 from B",
          "Change 5 from A"
        ]);

        // Verify change data is properly stored
        for (const dbChange of dbChanges) {
          expect(dbChange.data).toBeTruthy();
          const data = JSON.parse(dbChange.data!) as SyncChange;
          expect(data.bundle_format).toBe("jj-v1");
          expect(data.bundle).toBeTruthy();
        }
      } finally {
        db.close();
      }
    });

    it("Concurrent changes from both clients sync correctly", async () => {
      const projectId = "persistent-project-concurrent";

      // Connect both clients
      await connectAndSubscribe(
        clientA,
        server.getUrl(),
        "token-concurrent-a",
        projectId
      );
      await connectAndSubscribe(
        clientB,
        server.getUrl(),
        "token-concurrent-b",
        projectId
      );
      await delay(50);

      // Collect all pushes
      const pushesA: SyncPush[] = [];
      const pushesB: SyncPush[] = [];

      clientA.onReceive((msg) => {
        if (msg.type === "sync_push" && msg.project_id === projectId) {
          pushesA.push(msg as SyncPush);
        }
      });

      clientB.onReceive((msg) => {
        if (msg.type === "sync_push" && msg.project_id === projectId) {
          pushesB.push(msg as SyncPush);
        }
      });

      // Create changes from both clients
      const changesFromA: SyncChange[] = [];
      const changesFromB: SyncChange[] = [];

      for (let i = 0; i < 3; i++) {
        changesFromA.push(
          createTestChange({
            description: `Concurrent A-${i + 1}`,
            author: "user-a",
            parent_ids: i > 0 ? [changesFromA[i - 1].change_id] : []
          })
        );
        changesFromB.push(
          createTestChange({
            description: `Concurrent B-${i + 1}`,
            author: "user-b",
            parent_ids: i > 0 ? [changesFromB[i - 1].change_id] : []
          })
        );
      }

      // Send changes from both clients (interleaved)
      for (let i = 0; i < 3; i++) {
        clientA.send({
          type: "sync_request",
          project_id: projectId,
          change: changesFromA[i],
          client_state: {
            head_change_id: i > 0 ? changesFromA[i - 1].change_id : "",
            last_sync_id: ""
          },
          device_id: "device-a"
        });

        clientB.send({
          type: "sync_request",
          project_id: projectId,
          change: changesFromB[i],
          client_state: {
            head_change_id: i > 0 ? changesFromB[i - 1].change_id : "",
            last_sync_id: ""
          },
          device_id: "device-b"
        });
      }

      // Wait for all changes to propagate
      await delay(500);

      // Both clients should have received the other's changes
      expect(pushesA.length).toBe(3);
      expect(pushesB.length).toBe(3);

      // Verify A received all B's changes
      const pushADescriptions = pushesA.map((p) => p.change.description);
      expect(pushADescriptions).toContain("Concurrent B-1");
      expect(pushADescriptions).toContain("Concurrent B-2");
      expect(pushADescriptions).toContain("Concurrent B-3");

      // Verify B received all A's changes
      const pushBDescriptions = pushesB.map((p) => p.change.description);
      expect(pushBDescriptions).toContain("Concurrent A-1");
      expect(pushBDescriptions).toContain("Concurrent A-2");
      expect(pushBDescriptions).toContain("Concurrent A-3");

      // Server should have all 6 changes
      expect(server.getStats().totalChanges).toBe(6);

      // Stop server and verify SQLite
      clientA.disconnect();
      clientB.disconnect();
      await server.stop();

      const db = new ServerDatabase({ path: dbPath });
      db.migrate();

      try {
        const dbChanges = db.listChanges(projectId);
        expect(dbChanges.length).toBe(6);

        const dbDescriptions = dbChanges.map((c) => c.message);
        for (const changeA of changesFromA) {
          expect(dbDescriptions).toContain(changeA.description);
        }
        for (const changeB of changesFromB) {
          expect(dbDescriptions).toContain(changeB.description);
        }
      } finally {
        db.close();
      }
    });
  });

  describe("Server restart scenarios", () => {
    it("Multiple restarts maintain data integrity", async () => {
      const projectId = "persistent-project-multi-restart";
      let currentServer: MockSyncServer | null = server;
      const allChanges: SyncChange[] = [];
      let clientSession: SyncClient | null = null;

      try {
        // First session: Client A makes changes
        await connectAndSubscribe(clientA, currentServer.getUrl(), "token-multi-restart", projectId);
        await delay(50);

        const change1 = createTestChange({
          description: "Session 1 - Change 1",
          author: "user-a"
        });
        allChanges.push(change1);

        clientA.send({
          type: "sync_request",
          project_id: projectId,
          change: change1,
          client_state: { head_change_id: "", last_sync_id: "" },
          device_id: "device-a"
        });
        await waitForMessage<SyncResponse>(clientA, "sync_response");

        // First restart
        clientA.disconnect();
        await currentServer.stop();

        currentServer = new MockSyncServer({
          port,
          host: "localhost",
          dbPath,
          auth: { keys: AUTH_KEYS }
        });
        await currentServer.start();

        // Second session: Make more changes
        clientSession = createClient();
        await connectAndSubscribe(
          clientSession,
          currentServer.getUrl(),
          "token-multi-restart",
          projectId
        );
        await delay(50);

        // Verify session 1 change persisted
        expect(currentServer.getStats().totalChanges).toBe(1);

        const change2 = createTestChange({
          description: "Session 2 - Change 2",
          author: "user-a",
          parent_ids: [change1.change_id]
        });
        allChanges.push(change2);

        clientSession.send({
          type: "sync_request",
          project_id: projectId,
          change: change2,
          client_state: { head_change_id: change1.change_id, last_sync_id: "" },
          device_id: "device-a"
        });
        await waitForMessage<SyncResponse>(clientSession, "sync_response");

        clientSession.disconnect();
        clientSession = null;

        // Second restart
        await currentServer.stop();

        currentServer = new MockSyncServer({
          port,
          host: "localhost",
          dbPath,
          auth: { keys: AUTH_KEYS }
        });
        await currentServer.start();

        // Third session: Verify all data persisted and make one more change
        clientSession = createClient();
        await connectAndSubscribe(
          clientSession,
          currentServer.getUrl(),
          "token-multi-restart",
          projectId
        );
        await delay(50);

        // Verify both previous changes persisted
        expect(currentServer.getStats().totalChanges).toBe(2);

        const persistedChanges = currentServer.getStore().getProjectChanges(projectId);
        const descriptions = persistedChanges.map((c) => c.description).sort();
        expect(descriptions).toEqual(["Session 1 - Change 1", "Session 2 - Change 2"]);

        // Make one more change
        const change3 = createTestChange({
          description: "Session 3 - Change 3",
          author: "user-b",
          parent_ids: [allChanges[1].change_id]
        });
        allChanges.push(change3);

        clientSession.send({
          type: "sync_request",
          project_id: projectId,
          change: change3,
          client_state: { head_change_id: allChanges[1].change_id, last_sync_id: "" },
          device_id: "device-b"
        });
        await waitForMessage<SyncResponse>(clientSession, "sync_response");

        expect(currentServer.getStats().totalChanges).toBe(3);

        clientSession.disconnect();
        clientSession = null;
        await currentServer.stop();
        currentServer = null;

        // Final verification: Check SQLite directly
        const db = new ServerDatabase({ path: dbPath });
        db.migrate();

        try {
          const dbChanges = db.listChanges(projectId);
          expect(dbChanges.length).toBe(3);

          const dbDescriptions = dbChanges.map((c) => c.message);
          expect(dbDescriptions).toContain("Session 1 - Change 1");
          expect(dbDescriptions).toContain("Session 2 - Change 2");
          expect(dbDescriptions).toContain("Session 3 - Change 3");
        } finally {
          db.close();
        }
      } finally {
        if (clientSession) clientSession.disconnect();
        if (currentServer) await currentServer.stop();
      }
    });
  });
});
