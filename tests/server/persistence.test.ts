import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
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
  "token-restart-a",
  "token-restart-b",
  "token-reconnect-a",
  "token-reconnect-b",
  "token-project1-a1",
  "token-project1-a2",
  "token-project2-b1",
  "token-project2-b2",
  "token-history-a",
  "token-history-b"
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
      reject(new Error(`Timeout waiting for ${expected} pushes`));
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
  const dir = await mkdtemp(join(tmpdir(), "weldr-server-"));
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

describe("Server persistence", () => {
  it("persists changes across restart and allows clients to reconnect", async () => {
    const { dir, dbPath } = await createTempDbPath();
    const port = randomPort();
    const projectId = "persist-restart";
    const clientA = createClient();
    const clientB = createClient();
    let server: MockSyncServer | null = null;
    let restarted: MockSyncServer | null = null;

    try {
      server = new MockSyncServer({
        port,
        host: "localhost",
        dbPath,
        auth: { keys: AUTH_KEYS }
      });
      await server.start();

      await connectAndSubscribe(clientA, server.getUrl(), "token-restart-a", projectId);
      await connectAndSubscribe(clientB, server.getUrl(), "token-restart-b", projectId);
      await delay(50);

      const initialChange = createTestChange({ description: "Before restart" });
      const pushBeforeRestart = waitForMessage<SyncPush>(clientB, "sync_push");
      clientA.send({
        type: "sync_request",
        project_id: projectId,
        change: initialChange,
        client_state: { head_change_id: "", last_sync_id: "" },
        device_id: "device-a"
      });
      await waitForMessage<SyncResponse>(clientA, "sync_response");
      const pushBefore = await pushBeforeRestart;
      expect(pushBefore.change.change_id).toBe(initialChange.change_id);

      await server.stop();
      server = null;

      const authAfterRestartA = waitForMessage<AuthOk>(clientA, "auth_ok");
      const authAfterRestartB = waitForMessage<AuthOk>(clientB, "auth_ok");

      restarted = new MockSyncServer({
        port,
        host: "localhost",
        dbPath,
        auth: { keys: AUTH_KEYS }
      });
      await restarted.start();

      await authAfterRestartA;
      await authAfterRestartB;

      clientA.send({ type: "subscribe", project_id: projectId });
      clientB.send({ type: "subscribe", project_id: projectId });
      await delay(50);

      const persistedChangeIds = restarted
        .getStore()
        .getProjectChanges(projectId)
        .map((change) => change.change_id);
      expect(persistedChangeIds).toContain(initialChange.change_id);

      const nextChange = createTestChange({
        description: "After restart",
        parent_ids: [initialChange.change_id]
      });
      const pushAfterRestart = waitForMessage<SyncPush>(clientB, "sync_push");
      clientA.send({
        type: "sync_request",
        project_id: projectId,
        change: nextChange,
        client_state: { head_change_id: initialChange.change_id, last_sync_id: "" },
        device_id: "device-a"
      });
      await waitForMessage<SyncResponse>(clientA, "sync_response");
      const pushAfter = await pushAfterRestart;
      expect(pushAfter.change.change_id).toBe(nextChange.change_id);

      expect(restarted.getStats().totalChanges).toBe(2);
    } finally {
      clientA.disconnect();
      clientB.disconnect();
      if (server) {
        await server.stop();
      }
      if (restarted) {
        await restarted.stop();
      }
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("replays missed changes when a client reconnects", async () => {
    const { dir, dbPath } = await createTempDbPath();
    const port = randomPort();
    const projectId = "persist-missed";
    const clientA = createClient();
    const clientB = createClient();
    const server = new MockSyncServer({
      port,
      host: "localhost",
      dbPath,
      auth: { keys: AUTH_KEYS }
    });

    try {
      await server.start();

      await connectAndSubscribe(clientA, server.getUrl(), "token-reconnect-a", projectId);
      await connectAndSubscribe(clientB, server.getUrl(), "token-reconnect-b", projectId);
      await delay(50);

      clientB.disconnect();
      await delay(100);

      const missedChange1 = createTestChange({ description: "Missed change 1" });
      clientA.send({
        type: "sync_request",
        project_id: projectId,
        change: missedChange1,
        client_state: { head_change_id: "", last_sync_id: "" },
        device_id: "device-a"
      });
      await waitForMessage<SyncResponse>(clientA, "sync_response");

      await delay(20);

      const missedChange2 = createTestChange({
        description: "Missed change 2",
        parent_ids: [missedChange1.change_id]
      });
      clientA.send({
        type: "sync_request",
        project_id: projectId,
        change: missedChange2,
        client_state: { head_change_id: missedChange1.change_id, last_sync_id: "" },
        device_id: "device-a"
      });
      await waitForMessage<SyncResponse>(clientA, "sync_response");

      const authReconnect = waitForMessage<AuthOk>(clientB, "auth_ok");
      clientB.connect(server.getUrl(), "token-reconnect-b");
      await authReconnect;

      const pushPromise = waitForPushCount(clientB, projectId, 2, 4000);
      clientB.send({ type: "subscribe", project_id: projectId });
      const pushes = await pushPromise;
      const receivedIds = pushes.map((push) => push.change.change_id);

      expect(receivedIds).toContain(missedChange1.change_id);
      expect(receivedIds).toContain(missedChange2.change_id);
      expect(receivedIds.length).toBe(2);
      expect(server.getStats().totalChanges).toBe(2);
    } finally {
      clientA.disconnect();
      clientB.disconnect();
      await server.stop();
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("keeps multiple projects isolated", async () => {
    const { dir, dbPath } = await createTempDbPath();
    const port = randomPort();
    const projectOne = "persist-project-1";
    const projectTwo = "persist-project-2";
    const server = new MockSyncServer({
      port,
      host: "localhost",
      dbPath,
      auth: { keys: AUTH_KEYS }
    });

    const clientA1 = createClient();
    const clientA2 = createClient();
    const clientB1 = createClient();
    const clientB2 = createClient();

    try {
      await server.start();

      await connectAndSubscribe(clientA1, server.getUrl(), "token-project1-a1", projectOne);
      await connectAndSubscribe(clientA2, server.getUrl(), "token-project1-a2", projectOne);
      await connectAndSubscribe(clientB1, server.getUrl(), "token-project2-b1", projectTwo);
      await connectAndSubscribe(clientB2, server.getUrl(), "token-project2-b2", projectTwo);
      await delay(50);

      const projectOnePushes: SyncPush[] = [];
      const projectTwoPushes: SyncPush[] = [];

      clientA2.onReceive((message) => {
        if (message.type === "sync_push") {
          projectOnePushes.push(message as SyncPush);
        }
      });

      clientB2.onReceive((message) => {
        if (message.type === "sync_push") {
          projectTwoPushes.push(message as SyncPush);
        }
      });

      const changeOne = createTestChange({ description: "Project 1 change" });
      const projectOnePush = waitForMessage<SyncPush>(clientA2, "sync_push");
      clientA1.send({
        type: "sync_request",
        project_id: projectOne,
        change: changeOne,
        client_state: { head_change_id: "", last_sync_id: "" },
        device_id: "device-a1"
      });
      await waitForMessage<SyncResponse>(clientA1, "sync_response");
      const receivedProjectOne = await projectOnePush;
      expect(receivedProjectOne.project_id).toBe(projectOne);

      await delay(100);
      expect(projectTwoPushes.length).toBe(0);

      const changeTwo = createTestChange({ description: "Project 2 change" });
      const projectTwoPush = waitForMessage<SyncPush>(clientB2, "sync_push");
      clientB1.send({
        type: "sync_request",
        project_id: projectTwo,
        change: changeTwo,
        client_state: { head_change_id: "", last_sync_id: "" },
        device_id: "device-b1"
      });
      await waitForMessage<SyncResponse>(clientB1, "sync_response");
      const receivedProjectTwo = await projectTwoPush;
      expect(receivedProjectTwo.project_id).toBe(projectTwo);

      await delay(100);
      expect(projectOnePushes.length).toBe(1);
      expect(projectTwoPushes.length).toBe(1);
      expect(projectOnePushes.every((push) => push.project_id === projectOne)).toBe(true);
      expect(projectTwoPushes.every((push) => push.project_id === projectTwo)).toBe(true);

      const stats = server.getStats();
      expect(stats.projectCount).toBe(2);
      expect(stats.totalChanges).toBe(2);

      const projectOneIds = server
        .getStore()
        .getProjectChanges(projectOne)
        .map((change) => change.change_id);
      const projectTwoIds = server
        .getStore()
        .getProjectChanges(projectTwo)
        .map((change) => change.change_id);

      expect(projectOneIds).toEqual([changeOne.change_id]);
      expect(projectTwoIds).toEqual([changeTwo.change_id]);
    } finally {
      clientA1.disconnect();
      clientA2.disconnect();
      clientB1.disconnect();
      clientB2.disconnect();
      await server.stop();
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("replays large change histories quickly", async () => {
    const { dir, dbPath } = await createTempDbPath();
    const port = randomPort();
    const projectId = "persist-history";
    const server = new MockSyncServer({
      port,
      host: "localhost",
      dbPath,
      auth: { keys: AUTH_KEYS }
    });

    const clientA = createClient();
    const clientB = createClient();
    const changeCount = 200;

    try {
      await server.start();

      await connectAndSubscribe(clientA, server.getUrl(), "token-history-a", projectId);
      await connectAndSubscribe(clientB, server.getUrl(), "token-history-b", projectId);
      await delay(50);

      clientB.disconnect();
      await delay(100);

      const changes: SyncChange[] = [];
      for (let i = 0; i < changeCount; i += 1) {
        changes.push(
          createTestChange({
            description: `Bulk change ${i + 1}`,
            parent_ids: i === 0 ? [] : [changes[i - 1].change_id]
          })
        );
      }

      clientA.send({
        type: "pending_sync_request",
        project_id: projectId,
        changes,
        last_sync_id: ""
      });
      await waitForMessage<SyncResponse>(clientA, "sync_response");

      const authReconnect = waitForMessage<AuthOk>(clientB, "auth_ok");
      clientB.connect(server.getUrl(), "token-history-b");
      await authReconnect;

      const start = Date.now();
      const pushPromise = waitForPushCount(clientB, projectId, changeCount, 4000);
      clientB.send({ type: "subscribe", project_id: projectId });
      const pushes = await pushPromise;
      const durationMs = Date.now() - start;

      expect(pushes.length).toBe(changeCount);
      expect(durationMs).toBeLessThan(3000);
    } finally {
      clientA.disconnect();
      clientB.disconnect();
      await server.stop();
      await rm(dir, { recursive: true, force: true });
    }
  });
});
