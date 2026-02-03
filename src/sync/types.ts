export type ConnectionState =
  | "connecting"
  | "authenticating"
  | "connected"
  | "reconnecting"
  | "offline"
  | "error"
  | "disconnected";

export interface BaseMessage {
  type: string;
  id: string;
  ts: string;
}

export interface SyncChange {
  change_id: string;
  parent_ids: string[];
  description: string;
  author: string;
  bundle: string;
  bundle_format: "jj-v1";
}

export interface ClientState {
  head_change_id: string;
  last_sync_id: string;
}

export interface SyncRequest extends BaseMessage {
  type: "sync_request";
  project_id: string;
  change: SyncChange;
  client_state: ClientState;
  device_id: string;
  offline_queue_position?: number;
}

export interface PendingSyncRequest extends BaseMessage {
  type: "pending_sync_request";
  project_id: string;
  changes: SyncChange[];
  last_sync_id: string;
}

export interface SyncResponse extends BaseMessage {
  type: "sync_response";
  request_id: string;
  status: "accepted" | "merged" | "conflict" | "rejected";
  result?: {
    new_head_change_id: string;
    merged_from?: string[];
  };
  conflict?: {
    conflicting_files: string[];
    their_change_id: string;
    merge_base_id: string;
  };
  rejection?: {
    code: "INVALID_PARENT" | "PERMISSION_DENIED" | "PROJECT_LOCKED";
    message: string;
  };
}

export interface SyncPush extends BaseMessage {
  type: "sync_push";
  project_id: string;
  change: SyncChange & {
    author_type: "human" | "ai";
  };
  changed_files: Array<{
    path: string;
    status: "added" | "modified" | "removed";
  }>;
}

export interface AuthOk extends BaseMessage {
  type: "auth_ok";
  user_id: string;
  session_id: string;
  protocol?: {
    version: string;
    min_supported: string;
    features: string[];
  };
}

export interface AuthError extends BaseMessage {
  type: "auth_error";
  code: string;
  message?: string;
}

export interface ConflictNotify extends BaseMessage {
  type: "conflict_notify";
  project_id: string;
  conflict: {
    conflict_id: string;
    file_path: string;
    side_a: {
      change_id: string;
      author: string;
      timestamp: string;
    };
    side_b: {
      change_id: string;
      author: string;
      timestamp: string;
    };
    base_change_id: string;
    status: "unresolved" | "resolved";
    resolved_by?: string;
  };
}

export interface PresenceUpdate extends BaseMessage {
  type: "presence_update";
  project_id: string;
  members: Array<{
    user_id: string;
    display_name: string;
    status: "online" | "idle" | "offline";
    current_file?: string;
    last_active: string;
  }>;
}

export interface ErrorMessage extends BaseMessage {
  type: "error";
  code:
    | "INVALID_MESSAGE"
    | "UNKNOWN_MESSAGE_TYPE"
    | "PROJECT_NOT_FOUND"
    | "PERMISSION_DENIED"
    | "RATE_LIMITED"
    | "SERVER_ERROR"
    | "MAINTENANCE"
    | "VERSION_MISMATCH";
  message: string;
  details?: Record<string, unknown>;
  recoverable: boolean;
  request_id?: string;
}

export interface Ping extends BaseMessage {
  type: "ping";
}

export interface Pong extends BaseMessage {
  type: "pong";
}

export interface Subscribe extends BaseMessage {
  type: "subscribe";
  project_id: string;
}

export interface Unsubscribe extends BaseMessage {
  type: "unsubscribe";
  project_id: string;
}

export interface Ack extends BaseMessage {
  type: "ack";
  message_id: string;
}

export type SyncClientOutgoingMessage =
  | SyncRequest
  | PendingSyncRequest
  | Subscribe
  | Unsubscribe
  | Ping
  | Ack;

export type SyncClientIncomingMessage =
  | AuthOk
  | AuthError
  | SyncResponse
  | SyncPush
  | ConflictNotify
  | PresenceUpdate
  | ErrorMessage
  | Pong;

export type MessageInit<T extends BaseMessage> = T extends BaseMessage
  ? Omit<T, "id" | "ts"> & Partial<Pick<BaseMessage, "id" | "ts">>
  : never;

export type SyncClientOutgoingMessageInit = MessageInit<SyncClientOutgoingMessage>;
