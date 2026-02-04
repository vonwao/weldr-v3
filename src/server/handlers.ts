import { randomUUID } from "node:crypto";
import type WebSocket from "ws";
import type {
  SyncClientOutgoingMessage,
  SyncResponse,
  SyncPush,
  AuthOk,
  Pong,
  ErrorMessage,
  BaseMessage,
} from "../sync/types.js";
import type { Store, ConnectedClient } from "./store.js";

function createMessage<T extends BaseMessage>(partial: Omit<T, "id" | "ts">): T {
  return {
    ...partial,
    id: randomUUID(),
    ts: new Date().toISOString(),
  } as T;
}

function send(socket: WebSocket, message: BaseMessage): void {
  if (socket.readyState === 1) {
    socket.send(JSON.stringify(message));
  }
}

function broadcast(clients: ConnectedClient[], message: BaseMessage, excludeClientId?: string): void {
  for (const client of clients) {
    if (client.id !== excludeClientId) {
      send(client.socket, message);
    }
  }
}

export function handleAuth(socket: WebSocket, store: Store, token: string): ConnectedClient | null {
  const userId = `user_${token.slice(0, 8)}`;
  const sessionId = randomUUID();
  const clientId = randomUUID();

  const client: ConnectedClient = {
    id: clientId,
    socket,
    userId,
    sessionId,
    subscriptions: new Set(),
    connectedAt: new Date(),
  };

  store.addClient(client);

  const authOk = createMessage<AuthOk>({
    type: "auth_ok",
    user_id: userId,
    session_id: sessionId,
    protocol: {
      version: "1.0",
      min_supported: "1.0",
      features: ["sync", "presence"],
    },
  });

  send(socket, authOk);
  return client;
}

export function handleMessage(
  socket: WebSocket,
  store: Store,
  data: string
): void {
  const client = store.getClientBySocket(socket);
  if (!client) {
    const errorMsg = createMessage<ErrorMessage>({
      type: "error",
      code: "PERMISSION_DENIED",
      message: "Not authenticated",
      recoverable: false,
    });
    send(socket, errorMsg);
    return;
  }

  let message: SyncClientOutgoingMessage;
  try {
    message = JSON.parse(data) as SyncClientOutgoingMessage;
  } catch {
    const errorMsg = createMessage<ErrorMessage>({
      type: "error",
      code: "INVALID_MESSAGE",
      message: "Invalid JSON",
      recoverable: true,
    });
    send(socket, errorMsg);
    return;
  }

  switch (message.type) {
    case "ping":
      handlePing(socket, message.id);
      break;
    case "subscribe":
      handleSubscribe(client, store, message.project_id);
      break;
    case "unsubscribe":
      handleUnsubscribe(client, store, message.project_id);
      break;
    case "sync_request":
      handleSyncRequest(client, store, message);
      break;
    case "pending_sync_request":
      handlePendingSyncRequest(client, store, message);
      break;
    case "ack":
      break;
    default:
      const errorMsg = createMessage<ErrorMessage>({
        type: "error",
        code: "UNKNOWN_MESSAGE_TYPE",
        message: `Unknown message type: ${(message as BaseMessage).type}`,
        recoverable: true,
      });
      send(socket, errorMsg);
  }

  store.touchClient(client.id);
}

function handlePing(socket: WebSocket, requestId: string): void {
  const pong = createMessage<Pong>({ type: "pong" });
  send(socket, pong);
}

function handleSubscribe(client: ConnectedClient, store: Store, projectId: string): void {
  const lastSeen = store.getLastSeenForProject(client.userId, projectId);
  store.loadProjectFromDatabase(projectId);
  store.subscribeToProject(client.id, projectId);

  if (lastSeen !== null) {
    const missedChanges = store.getProjectChangesSince(projectId, lastSeen);
    for (const change of missedChanges) {
      const push = createMessage<SyncPush>({
        type: "sync_push",
        project_id: projectId,
        change: {
          ...change,
          author_type: "human",
        },
        changed_files: [],
      });
      send(client.socket, push);
    }
  }
}

function handleUnsubscribe(client: ConnectedClient, store: Store, projectId: string): void {
  store.unsubscribeFromProject(client.id, projectId);
}

function handleSyncRequest(
  client: ConnectedClient,
  store: Store,
  message: SyncClientOutgoingMessage & { type: "sync_request" }
): void {
  const { project_id, change, id: requestId } = message;

  store.addChange(project_id, change);

  const response = createMessage<SyncResponse>({
    type: "sync_response",
    request_id: requestId,
    status: "accepted",
    result: {
      new_head_change_id: change.change_id,
    },
  });
  send(client.socket, response);

  const subscribers = store.getProjectSubscribers(project_id);
  const push = createMessage<SyncPush>({
    type: "sync_push",
    project_id,
    change: {
      ...change,
      author_type: "human",
    },
    changed_files: [],
  });
  broadcast(subscribers, push, client.id);
  for (const subscriber of subscribers) {
    if (subscriber.id !== client.id) {
      store.touchClient(subscriber.id);
    }
  }
}

function handlePendingSyncRequest(
  client: ConnectedClient,
  store: Store,
  message: SyncClientOutgoingMessage & { type: "pending_sync_request" }
): void {
  const { project_id, changes, id: requestId } = message;

  for (const change of changes) {
    store.addChange(project_id, change);

    const subscribers = store.getProjectSubscribers(project_id);
    const push = createMessage<SyncPush>({
      type: "sync_push",
      project_id,
      change: {
        ...change,
        author_type: "human",
      },
      changed_files: [],
    });
    broadcast(subscribers, push, client.id);
    for (const subscriber of subscribers) {
      if (subscriber.id !== client.id) {
        store.touchClient(subscriber.id);
      }
    }
  }

  const lastChange = changes[changes.length - 1];
  const response = createMessage<SyncResponse>({
    type: "sync_response",
    request_id: requestId,
    status: "accepted",
    result: lastChange
      ? { new_head_change_id: lastChange.change_id }
      : undefined,
  });
  send(client.socket, response);
}

export function handleDisconnect(socket: WebSocket, store: Store): void {
  const client = store.getClientBySocket(socket);
  if (client) {
    store.removeClient(client.id);
  }
}
