import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { MockSyncServer } from "../../src/server/index.js";
import { SyncClient } from "../../src/sync/SyncClient.js";
import type {
  SyncChange,
  SyncClientIncomingMessage,
  SyncPush,
  AuthOk,
  SyncResponse,
} from "../../src/sync/types.js";

const AUTH_KEYS = [
  "token-bidirectional-a",
  "token-bidirectional-b",
  "token-client-a",
  "token-client-b",
  "token-early",
  "token-late",
  "token-offline-a",
  "token-offline-b",
  "token-rapid-a",
  "token-rapid-b",
  "token-unsub-a",
  "token-unsub-b",
  "token-verify-a",
  "token-verify-b",
];

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Helper to wait for a specific message type from a client
 */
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

/**
 * Helper to create a test SyncChange
 */
function createTestChange(overrides: Partial<SyncChange> = {}): SyncChange {
  return {
    change_id: randomUUID(),
    parent_ids: [],
    description: "Test change",
    author: "test-user",
    bundle: Buffer.from("test-diff-content").toString("base64"),
    bundle_format: "jj-v1",
    ...overrides,
  };
}

describe("E2E: Multi-client sync", () => {
  let server: MockSyncServer;
  let serverPort: number;
  let clientA: SyncClient;
  let clientB: SyncClient;

  beforeEach(async () => {
    // Use a random port to avoid conflicts
    serverPort = 9000 + Math.floor(Math.random() * 1000);
    server = new MockSyncServer({
      port: serverPort,
      host: "localhost",
      auth: { keys: AUTH_KEYS },
      dbPath: ":memory:",  // Use in-memory DB to avoid state leaking between tests
    });
    await server.start();

    // Create two sync clients
    clientA = new SyncClient();
    clientB = new SyncClient();
  });

  afterEach(async () => {
    // Disconnect clients first
    clientA.disconnect();
    clientB.disconnect();

    // Stop server
    await server.stop();
  });

  describe("Two clients sync through server", () => {
    it("Client A sends change, Client B receives it via sync_push", async () => {
      const projectId = "test-project-1";
      const tokenA = "token-client-a";
      const tokenB = "token-client-b";

      // Step 1: Start mock server (already done in beforeEach)
      expect(server.getStats().clientCount).toBe(0);

      // Step 2: Client A connects and subscribes
      clientA.connect(server.getUrl(), tokenA);
      const authOkA = await waitForMessage<AuthOk>(clientA, "auth_ok");
      expect(authOkA.type).toBe("auth_ok");

      // Subscribe Client A to project
      clientA.send({ type: "subscribe", project_id: projectId });
      await delay(50); // Allow subscription to process

      expect(server.getStats().clientCount).toBe(1);

      // Step 3: Client B connects and subscribes
      clientB.connect(server.getUrl(), tokenB);
      const authOkB = await waitForMessage<AuthOk>(clientB, "auth_ok");
      expect(authOkB.type).toBe("auth_ok");

      // Subscribe Client B to project
      clientB.send({ type: "subscribe", project_id: projectId });
      await delay(50); // Allow subscription to process

      expect(server.getStats().clientCount).toBe(2);

      // Step 4: Client A makes a change
      const changeFromA = createTestChange({
        description: "Change from Client A",
        author: "user-a",
      });

      // Set up listener for Client B to receive the push BEFORE Client A sends
      const pushPromiseB = waitForMessage<SyncPush>(clientB, "sync_push");

      // Client A sends sync request
      clientA.send({
        type: "sync_request",
        project_id: projectId,
        change: changeFromA,
        client_state: {
          head_change_id: "",
          last_sync_id: "",
        },
        device_id: "device-a",
      });

      // Client A should receive sync_response
      const responseA = await waitForMessage<SyncResponse>(clientA, "sync_response");
      expect(responseA.status).toBe("accepted");
      expect(responseA.result?.new_head_change_id).toBe(changeFromA.change_id);

      // Step 5: Client B should receive sync_push
      const pushB = await pushPromiseB;
      expect(pushB.type).toBe("sync_push");
      expect(pushB.project_id).toBe(projectId);
      expect(pushB.change.change_id).toBe(changeFromA.change_id);
      expect(pushB.change.description).toBe("Change from Client A");
      expect(pushB.change.author).toBe("user-a");
      expect(pushB.change.author_type).toBe("human");

      // Verify server state
      const stats = server.getStats();
      expect(stats.totalChanges).toBe(1);
    });

    it("Bidirectional sync: Both clients send and receive changes", async () => {
      const projectId = "test-project-bidirectional";
      const tokenA = "token-bidirectional-a";
      const tokenB = "token-bidirectional-b";

      // Connect both clients
      clientA.connect(server.getUrl(), tokenA);
      await waitForMessage<AuthOk>(clientA, "auth_ok");
      clientA.send({ type: "subscribe", project_id: projectId });

      clientB.connect(server.getUrl(), tokenB);
      await waitForMessage<AuthOk>(clientB, "auth_ok");
      clientB.send({ type: "subscribe", project_id: projectId });

      await delay(50); // Allow subscriptions to process

      // Step 4: Client A makes a change
      const changeFromA = createTestChange({
        description: "First change from A",
        author: "author-a",
      });

      const pushPromiseB1 = waitForMessage<SyncPush>(clientB, "sync_push");

      clientA.send({
        type: "sync_request",
        project_id: projectId,
        change: changeFromA,
        client_state: { head_change_id: "", last_sync_id: "" },
        device_id: "device-a",
      });

      await waitForMessage<SyncResponse>(clientA, "sync_response");
      const pushB1 = await pushPromiseB1;
      expect(pushB1.change.description).toBe("First change from A");

      // Step 5: Client B makes a change
      const changeFromB = createTestChange({
        change_id: randomUUID(),
        parent_ids: [changeFromA.change_id],
        description: "Response change from B",
        author: "author-b",
      });

      const pushPromiseA = waitForMessage<SyncPush>(clientA, "sync_push");

      clientB.send({
        type: "sync_request",
        project_id: projectId,
        change: changeFromB,
        client_state: {
          head_change_id: changeFromA.change_id,
          last_sync_id: pushB1.id,
        },
        device_id: "device-b",
      });

      await waitForMessage<SyncResponse>(clientB, "sync_response");

      // Step 6: Client A receives the change from B
      const pushA = await pushPromiseA;
      expect(pushA.change.description).toBe("Response change from B");
      expect(pushA.change.author).toBe("author-b");

      // Verify both have same state - server has both changes
      const stats = server.getStats();
      expect(stats.totalChanges).toBe(2);
      expect(stats.projectCount).toBe(1);
    });

    it("Multiple rapid changes sync correctly", async () => {
      const projectId = "test-project-rapid";

      // Connect both clients
      clientA.connect(server.getUrl(), "token-rapid-a");
      await waitForMessage<AuthOk>(clientA, "auth_ok");
      clientA.send({ type: "subscribe", project_id: projectId });

      clientB.connect(server.getUrl(), "token-rapid-b");
      await waitForMessage<AuthOk>(clientB, "auth_ok");
      clientB.send({ type: "subscribe", project_id: projectId });

      await delay(50);

      // Collect all pushes received by Client B
      const receivedPushes: SyncPush[] = [];
      clientB.onReceive((msg) => {
        if (msg.type === "sync_push") {
          receivedPushes.push(msg as SyncPush);
        }
      });

      // Client A sends multiple changes rapidly
      const changes: SyncChange[] = [];
      for (let i = 0; i < 5; i++) {
        const change = createTestChange({
          description: `Rapid change ${i + 1}`,
          parent_ids: changes.length > 0 ? [changes[changes.length - 1].change_id] : [],
        });
        changes.push(change);

        clientA.send({
          type: "sync_request",
          project_id: projectId,
          change,
          client_state: {
            head_change_id: changes.length > 1 ? changes[changes.length - 2].change_id : "",
            last_sync_id: "",
          },
          device_id: "device-a",
        });
      }

      // Wait for all changes to propagate
      await delay(500);

      // Verify Client B received all 5 pushes
      expect(receivedPushes.length).toBe(5);

      // Verify order and content
      for (let i = 0; i < 5; i++) {
        const push = receivedPushes.find((p) => p.change.description === `Rapid change ${i + 1}`);
        expect(push).toBeDefined();
        expect(push?.change.change_id).toBe(changes[i].change_id);
      }

      // Verify server state
      expect(server.getStats().totalChanges).toBe(5);
    });

    it("Late-joining client can subscribe and receive new changes", async () => {
      const projectId = "test-project-late-join";

      // Client A connects first
      clientA.connect(server.getUrl(), "token-early");
      await waitForMessage<AuthOk>(clientA, "auth_ok");
      clientA.send({ type: "subscribe", project_id: projectId });
      await delay(50);

      // Client A makes a change before B joins
      const earlyChange = createTestChange({ description: "Early change" });
      clientA.send({
        type: "sync_request",
        project_id: projectId,
        change: earlyChange,
        client_state: { head_change_id: "", last_sync_id: "" },
        device_id: "device-a",
      });
      await waitForMessage<SyncResponse>(clientA, "sync_response");

      // Now Client B joins
      clientB.connect(server.getUrl(), "token-late");
      await waitForMessage<AuthOk>(clientB, "auth_ok");
      clientB.send({ type: "subscribe", project_id: projectId });
      await delay(50);

      // Set up listener for Client B
      const pushPromiseB = waitForMessage<SyncPush>(clientB, "sync_push");

      // Client A makes another change
      const lateChange = createTestChange({
        description: "Late change after B joined",
        parent_ids: [earlyChange.change_id],
      });
      clientA.send({
        type: "sync_request",
        project_id: projectId,
        change: lateChange,
        client_state: { head_change_id: earlyChange.change_id, last_sync_id: "" },
        device_id: "device-a",
      });

      // Client B should receive the new change
      const pushB = await pushPromiseB;
      expect(pushB.change.description).toBe("Late change after B joined");

      // Server should have both changes
      expect(server.getStats().totalChanges).toBe(2);
    });

    it("Client unsubscribe stops receiving pushes", async () => {
      const projectId = "test-project-unsubscribe";

      // Connect both clients
      clientA.connect(server.getUrl(), "token-unsub-a");
      await waitForMessage<AuthOk>(clientA, "auth_ok");
      clientA.send({ type: "subscribe", project_id: projectId });

      clientB.connect(server.getUrl(), "token-unsub-b");
      await waitForMessage<AuthOk>(clientB, "auth_ok");
      clientB.send({ type: "subscribe", project_id: projectId });
      await delay(50);

      // Collect pushes for Client B
      const receivedPushes: SyncPush[] = [];
      clientB.onReceive((msg) => {
        if (msg.type === "sync_push") {
          receivedPushes.push(msg as SyncPush);
        }
      });

      // Client A makes first change
      clientA.send({
        type: "sync_request",
        project_id: projectId,
        change: createTestChange({ description: "Before unsubscribe" }),
        client_state: { head_change_id: "", last_sync_id: "" },
        device_id: "device-a",
      });
      await delay(100);

      expect(receivedPushes.length).toBe(1);
      expect(receivedPushes[0].change.description).toBe("Before unsubscribe");

      // Client B unsubscribes
      clientB.send({ type: "unsubscribe", project_id: projectId });
      await delay(50);

      // Client A makes another change
      clientA.send({
        type: "sync_request",
        project_id: projectId,
        change: createTestChange({ description: "After unsubscribe" }),
        client_state: { head_change_id: "", last_sync_id: "" },
        device_id: "device-a",
      });
      await delay(100);

      // Client B should NOT have received the second change
      expect(receivedPushes.length).toBe(1);
    });

    it("pending_sync_request flushes offline queue and broadcasts all changes", async () => {
      const projectId = "test-project-offline-queue";

      // Connect both clients
      clientA.connect(server.getUrl(), "token-offline-a");
      await waitForMessage<AuthOk>(clientA, "auth_ok");
      clientA.send({ type: "subscribe", project_id: projectId });

      clientB.connect(server.getUrl(), "token-offline-b");
      await waitForMessage<AuthOk>(clientB, "auth_ok");
      clientB.send({ type: "subscribe", project_id: projectId });
      await delay(50);

      // Collect pushes for Client B
      const receivedPushes: SyncPush[] = [];
      clientB.onReceive((msg) => {
        if (msg.type === "sync_push") {
          receivedPushes.push(msg as SyncPush);
        }
      });

      // Simulate offline queue with 3 changes
      const offlineChanges: SyncChange[] = [
        createTestChange({ description: "Offline change 1" }),
        createTestChange({ description: "Offline change 2" }),
        createTestChange({ description: "Offline change 3" }),
      ];

      // Set parent chain
      offlineChanges[1].parent_ids = [offlineChanges[0].change_id];
      offlineChanges[2].parent_ids = [offlineChanges[1].change_id];

      // Client A sends pending_sync_request (simulating reconnect after offline)
      clientA.send({
        type: "pending_sync_request",
        project_id: projectId,
        changes: offlineChanges,
        last_sync_id: "",
      });

      // Wait for sync response
      const response = await waitForMessage<SyncResponse>(clientA, "sync_response");
      expect(response.status).toBe("accepted");
      expect(response.result?.new_head_change_id).toBe(offlineChanges[2].change_id);

      // Wait for all pushes to propagate
      await delay(200);

      // Client B should have received all 3 changes
      expect(receivedPushes.length).toBe(3);

      const descriptions = receivedPushes.map((p) => p.change.description);
      expect(descriptions).toContain("Offline change 1");
      expect(descriptions).toContain("Offline change 2");
      expect(descriptions).toContain("Offline change 3");

      // Server should have all 3 changes
      expect(server.getStats().totalChanges).toBe(3);
    });
  });

  describe("Server state verification", () => {
    it("Both clients end up with same logical state after sync", async () => {
      const projectId = "test-project-state-verify";

      // Connect both clients
      clientA.connect(server.getUrl(), "token-verify-a");
      await waitForMessage<AuthOk>(clientA, "auth_ok");
      clientA.send({ type: "subscribe", project_id: projectId });

      clientB.connect(server.getUrl(), "token-verify-b");
      await waitForMessage<AuthOk>(clientB, "auth_ok");
      clientB.send({ type: "subscribe", project_id: projectId });
      await delay(50);

      // Track state for both clients
      const clientAState: { received: SyncPush[]; sent: SyncChange[] } = { received: [], sent: [] };
      const clientBState: { received: SyncPush[]; sent: SyncChange[] } = { received: [], sent: [] };

      clientA.onReceive((msg) => {
        if (msg.type === "sync_push") {
          clientAState.received.push(msg as SyncPush);
        }
      });

      clientB.onReceive((msg) => {
        if (msg.type === "sync_push") {
          clientBState.received.push(msg as SyncPush);
        }
      });

      // Client A sends change 1
      const change1 = createTestChange({ description: "Change 1 from A" });
      clientAState.sent.push(change1);
      clientA.send({
        type: "sync_request",
        project_id: projectId,
        change: change1,
        client_state: { head_change_id: "", last_sync_id: "" },
        device_id: "device-a",
      });
      await delay(100);

      // Client B sends change 2
      const change2 = createTestChange({
        description: "Change 2 from B",
        parent_ids: [change1.change_id],
      });
      clientBState.sent.push(change2);
      clientB.send({
        type: "sync_request",
        project_id: projectId,
        change: change2,
        client_state: { head_change_id: change1.change_id, last_sync_id: "" },
        device_id: "device-b",
      });
      await delay(100);

      // Client A sends change 3
      const change3 = createTestChange({
        description: "Change 3 from A",
        parent_ids: [change2.change_id],
      });
      clientAState.sent.push(change3);
      clientA.send({
        type: "sync_request",
        project_id: projectId,
        change: change3,
        client_state: { head_change_id: change2.change_id, last_sync_id: "" },
        device_id: "device-a",
      });
      await delay(100);

      // Verify: Both clients should have the same set of changes
      // Client A sent 2, received 1 (from B)
      // Client B sent 1, received 2 (from A)
      expect(clientAState.sent.length).toBe(2);
      expect(clientAState.received.length).toBe(1);
      expect(clientAState.received[0].change.description).toBe("Change 2 from B");

      expect(clientBState.sent.length).toBe(1);
      expect(clientBState.received.length).toBe(2);

      // Combine sent + received to get total knowledge
      const clientAKnowledge = new Set([
        ...clientAState.sent.map((c) => c.change_id),
        ...clientAState.received.map((p) => p.change.change_id),
      ]);

      const clientBKnowledge = new Set([
        ...clientBState.sent.map((c) => c.change_id),
        ...clientBState.received.map((p) => p.change.change_id),
      ]);

      // Both should know about all 3 changes
      expect(clientAKnowledge.size).toBe(3);
      expect(clientBKnowledge.size).toBe(3);

      // The sets should be identical
      expect([...clientAKnowledge].sort()).toEqual([...clientBKnowledge].sort());

      // Server should also have all 3 changes
      expect(server.getStats().totalChanges).toBe(3);
    });
  });
});
