# WELDR Sync Protocol

*Design Document — 2026-02-03*

This document defines the sync protocol between the WELDR local agent and the cloud service.

---

## Overview

The sync protocol enables real-time, bidirectional synchronization of code changes between local clients and the WELDR cloud. It's designed around the architectural decisions in `DECISIONS.md`:

- **Server-side authoritative merge** — Cloud runs jj, clients send changes
- **Debounced sync (5s)** — Changes batched locally before sending
- **Offline queue** — Changes queued when disconnected, sent on reconnect
- **Non-blocking conflicts** — Conflicts surfaced but don't stop work

---

## Transport Layer

### Recommendation: WebSocket with HTTP Fallback

**Primary:** WebSocket (wss://)
**Fallback:** HTTP long-polling (for restrictive networks)

### Why WebSocket?

| Requirement | WebSocket | HTTP Polling | Server-Sent Events |
|-------------|-----------|--------------|-------------------|
| Bidirectional real-time | ✅ Native | ❌ Requires polling | ❌ Server→client only |
| Low latency | ✅ Persistent connection | ❌ Connection overhead | ✅ Persistent |
| Server push (team changes) | ✅ Native | ❌ Must poll | ✅ Native |
| Client push (local changes) | ✅ Native | ✅ POST requests | ❌ Needs separate channel |
| Firewall friendly | ⚠️ Most pass | ✅ Always works | ✅ Always works |
| Mobile/unstable networks | ⚠️ Needs reconnect logic | ✅ Stateless | ⚠️ Needs reconnect |

**Decision:** WebSocket is ideal for our bidirectional, real-time needs. HTTP fallback handles edge cases.

### Connection Endpoints

```
Production:  wss://sync.weldr.dev/v1/ws
Staging:     wss://sync.staging.weldr.dev/v1/ws
HTTP Fallback: https://sync.weldr.dev/v1/poll
```

---

## Authentication Flow

### Initial Authentication

1. User authenticates via CLI (`weldr login`) or desktop app
2. OAuth flow with identity provider (GitHub, Google, or Weldr account)
3. Client receives JWT access token + refresh token
4. Tokens stored securely in OS keychain

### WebSocket Authentication

WebSocket doesn't support custom headers in the browser, so we authenticate in the connection handshake:

```
1. Client connects: wss://sync.weldr.dev/v1/ws?token=<jwt>
2. Server validates JWT
3. Server sends: { "type": "auth_ok", "user_id": "...", "session_id": "..." }
   OR
   Server sends: { "type": "auth_error", "code": "TOKEN_EXPIRED", ... }
4. If expired, client refreshes token and reconnects
```

### Token Refresh

```typescript
// On auth_error with TOKEN_EXPIRED
async function handleTokenExpired() {
  const newToken = await refreshAccessToken(refreshToken);
  reconnectWebSocket(newToken);
}
```

### Session Management

- Each WebSocket connection = one session
- Session tied to: user, project, device
- Multiple devices can connect simultaneously (same user, same project)
- Server tracks active sessions for presence features

---

## Message Format

All messages are JSON. Every message has:
- `type` — Message type identifier
- `id` — Unique message ID (for request-response correlation)
- `ts` — ISO 8601 timestamp

### Base Message Schema

```typescript
interface BaseMessage {
  type: string;
  id: string;        // UUID v4
  ts: string;        // ISO 8601: "2026-02-03T14:30:00.000Z"
}
```

### Message Types

#### Client → Server

| Type | Purpose |
|------|---------|
| `sync_request` | Send local changes to server |
| `subscribe` | Subscribe to project updates |
| `unsubscribe` | Unsubscribe from project |
| `ping` | Keep-alive |
| `ack` | Acknowledge received message |

#### Server → Client

| Type | Purpose |
|------|---------|
| `auth_ok` | Authentication successful |
| `auth_error` | Authentication failed |
| `sync_response` | Response to sync_request |
| `sync_push` | Server pushing changes to client |
| `conflict_notify` | Conflict detected |
| `presence_update` | Team member activity |
| `pong` | Response to ping |
| `error` | General error |

---

## Change Format

### Decision: jj-native Bundles

After considering options, we use **jj operation bundles** — jj's native format for transferring repository state.

| Format | Pros | Cons |
|--------|------|------|
| Git-style diffs | Universal, readable | Loses jj metadata, harder to apply |
| Full file contents | Simple | Bandwidth heavy |
| jj bundles | Native, preserves all metadata | Less portable |
| Custom patch format | Flexible | Maintenance burden |

**Rationale:**
- Both client and server run jj
- Bundles preserve change IDs, operation history, conflict state
- jj handles the complexity of applying changes correctly

### Sync Request (Client → Server)

```typescript
interface SyncRequest extends BaseMessage {
  type: "sync_request";
  project_id: string;

  // The change being synced
  change: {
    change_id: string;        // jj change ID (stable identifier)
    parent_ids: string[];     // Parent change IDs
    description: string;      // Commit message
    author: string;           // User ID or email

    // The actual content diff
    bundle: string;           // Base64-encoded jj bundle
    bundle_format: "jj-v1";   // Version for future compat
  };

  // Client state for conflict detection
  client_state: {
    head_change_id: string;   // Client's current head
    last_sync_id: string;     // Last successful sync message ID
  };

  // Metadata
  device_id: string;
  offline_queue_position?: number;  // If from offline queue
}
```

### Sync Response (Server → Client)

```typescript
interface SyncResponse extends BaseMessage {
  type: "sync_response";
  request_id: string;         // Correlates to sync_request.id

  status: "accepted" | "merged" | "conflict" | "rejected";

  // If status is "accepted" or "merged"
  result?: {
    new_head_change_id: string;
    merged_from?: string[];   // If auto-merged with other changes
  };

  // If status is "conflict"
  conflict?: {
    conflicting_files: string[];
    their_change_id: string;  // The change that conflicts
    merge_base_id: string;    // Common ancestor
  };

  // If status is "rejected"
  rejection?: {
    code: "INVALID_PARENT" | "PERMISSION_DENIED" | "PROJECT_LOCKED";
    message: string;
  };
}
```

### Server Push (Server → Client)

When other team members (or AI) make changes:

```typescript
interface SyncPush extends BaseMessage {
  type: "sync_push";
  project_id: string;

  // The incoming change
  change: {
    change_id: string;
    parent_ids: string[];
    description: string;
    author: string;
    author_type: "human" | "ai";  // Distinguish AI commits

    bundle: string;
    bundle_format: "jj-v1";
  };

  // Files changed (for UI display before applying)
  changed_files: Array<{
    path: string;
    status: "added" | "modified" | "removed";
  }>;
}
```

---

## Conflict Handling at Protocol Level

### Detection

Conflicts are detected server-side when jj cannot auto-merge:

1. Client A sends `sync_request` with changes to `auth.ts`
2. Client B sends `sync_request` with changes to `auth.ts`
3. Server receives both, attempts merge
4. jj produces conflict markers in `auth.ts`
5. Server sends `conflict_notify` to all clients

### Conflict Notification

```typescript
interface ConflictNotify extends BaseMessage {
  type: "conflict_notify";
  project_id: string;

  conflict: {
    conflict_id: string;           // Unique ID for this conflict
    file_path: string;

    // The two sides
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

    // Merge base
    base_change_id: string;

    // Current state
    status: "unresolved" | "resolved";
    resolved_by?: string;
  };
}
```

### Resolution Flow

```
1. Conflict detected → conflict_notify to all clients
2. Any client can resolve (edit file, remove markers)
3. Client sends sync_request with resolution
4. Server verifies conflict is resolved
5. Server sends conflict_notify with status: "resolved"
```

### Conflict Persistence

- Conflicts persist in jj's native format
- Clients can work on other files while conflicts exist
- Dashboard shows all unresolved conflicts
- Optional: periodic nudges for old conflicts

---

## Reconnection Strategy

### Connection States

```typescript
type ConnectionState =
  | "connecting"      // Initial connection attempt
  | "authenticating"  // Connected, awaiting auth
  | "connected"       // Fully operational
  | "reconnecting"    // Lost connection, trying to restore
  | "offline"         // Gave up, queuing changes locally
  | "error";          // Unrecoverable error
```

### Reconnection Algorithm

Exponential backoff with jitter:

```typescript
const RECONNECT_CONFIG = {
  initialDelay: 1000,      // 1 second
  maxDelay: 30000,         // 30 seconds
  multiplier: 2,
  jitter: 0.3,             // ±30% randomization
  maxAttempts: 10,         // Before going "offline"
};

function getReconnectDelay(attempt: number): number {
  const delay = Math.min(
    RECONNECT_CONFIG.initialDelay * Math.pow(RECONNECT_CONFIG.multiplier, attempt),
    RECONNECT_CONFIG.maxDelay
  );
  const jitter = delay * RECONNECT_CONFIG.jitter * (Math.random() * 2 - 1);
  return Math.round(delay + jitter);
}
```

### Reconnection Sequence

```
1. Connection lost
2. State → "reconnecting"
3. Attempt reconnect with backoff
4. If successful:
   a. Re-authenticate (token may have refreshed)
   b. Send pending_sync_request with queued changes
   c. Request missed changes since last_sync_id
   d. State → "connected"
5. If max attempts exceeded:
   a. State → "offline"
   b. Continue queuing changes locally
   c. Retry periodically (every 60s) with single attempt
```

### Offline Queue

When offline, changes queue locally:

```typescript
interface QueuedChange {
  id: string;
  timestamp: string;
  change: SyncRequest["change"];
  attempts: number;
  lastError?: string;
}

// Queue stored in: ~/.weldr/offline-queue/<project_id>.json
```

### Sync on Reconnect

```typescript
interface PendingSyncRequest extends BaseMessage {
  type: "pending_sync_request";
  project_id: string;

  // All queued changes in order
  changes: Array<SyncRequest["change"]>;

  // Client's last known state
  last_sync_id: string;
}
```

Server response includes:
- Which queued changes were applied
- Which had conflicts
- Any changes client missed while offline

---

## Keep-Alive

### Ping/Pong

```typescript
// Client → Server (every 30 seconds)
interface Ping extends BaseMessage {
  type: "ping";
}

// Server → Client
interface Pong extends BaseMessage {
  type: "pong";
}
```

### Connection Health

- Client sends ping every 30 seconds
- If no pong within 10 seconds, connection considered unhealthy
- After 3 missed pongs, initiate reconnection

---

## Presence (Optional Feature)

Track who's online and what they're editing:

```typescript
interface PresenceUpdate extends BaseMessage {
  type: "presence_update";
  project_id: string;

  members: Array<{
    user_id: string;
    display_name: string;
    status: "online" | "idle" | "offline";
    current_file?: string;    // What file they have open
    last_active: string;
  }>;
}
```

Presence is best-effort and not critical for core functionality.

---

## Error Handling

### Error Message Format

```typescript
interface ErrorMessage extends BaseMessage {
  type: "error";
  code: ErrorCode;
  message: string;
  details?: Record<string, unknown>;
  recoverable: boolean;
  request_id?: string;  // If error relates to specific request
}

type ErrorCode =
  | "INVALID_MESSAGE"       // Malformed JSON or schema violation
  | "UNKNOWN_MESSAGE_TYPE"  // Unrecognized type field
  | "PROJECT_NOT_FOUND"     // Invalid project_id
  | "PERMISSION_DENIED"     // User can't access project
  | "RATE_LIMITED"          // Too many requests
  | "SERVER_ERROR"          // Internal server error
  | "MAINTENANCE"           // Server in maintenance mode
  | "VERSION_MISMATCH";     // Client protocol version too old
```

### Rate Limiting

- Sync requests: 60 per minute per client
- Rate limit response includes `retry_after` in seconds
- Exceeded limits → temporary block, not disconnect

---

## Protocol Versioning

### Version Header

Client includes protocol version in connection:

```
wss://sync.weldr.dev/v1/ws?token=...&protocol=1.0
```

### Version Negotiation

```typescript
interface AuthOk extends BaseMessage {
  type: "auth_ok";
  user_id: string;
  session_id: string;

  protocol: {
    version: "1.0";
    min_supported: "1.0";
    features: string[];  // Optional feature flags
  };
}
```

### Breaking Changes

- Minor version (1.x): Additive changes, backward compatible
- Major version (2.x): New endpoint (`/v2/ws`), old version deprecated

---

## Security Considerations

### Transport Security

- TLS 1.3 required (wss://)
- Certificate pinning recommended for mobile clients

### Message Security

- JWTs signed with RS256
- Token expiry: 1 hour (access), 30 days (refresh)
- Bundle content is not encrypted (TLS handles transport)

### Input Validation

Server validates all incoming messages:
- JSON schema validation
- Bundle integrity check
- Path traversal prevention in file paths
- Size limits (max 10MB per bundle)

---

## Example Flow

### Normal Sync

```
Client                                  Server
  |                                        |
  |-- sync_request (change to auth.ts) --> |
  |                                        | (applies via jj)
  |<-- sync_response (accepted) ---------- |
  |                                        |
```

### Auto-Merge

```
Client A                Server                Client B
  |                        |                      |
  |-- sync_request ------> |                      |
  |                        |<-- sync_request ---- |
  |                        | (jj auto-merges)     |
  |<-- sync_response ----- |                      |
  |    (merged)            |---- sync_response -> |
  |                        |     (merged)         |
  |<-- sync_push --------- |---- sync_push -----> |
  |    (other's changes)   |    (other's changes) |
```

### Conflict

```
Client A                Server                Client B
  |                        |                      |
  |-- sync_request ------> |                      |
  |                        |<-- sync_request ---- |
  |                        | (jj can't merge)     |
  |<-- sync_response ----- |---- sync_response -> |
  |    (conflict)          |     (conflict)       |
  |<-- conflict_notify --- |---- conflict_notify> |
  |                        |                      |
  | (User resolves in editor)                     |
  |-- sync_request ------> |                      |
  |    (resolution)        |                      |
  |<-- sync_response ----- |                      |
  |<-- conflict_notify --- |---- conflict_notify> |
  |    (resolved)          |     (resolved)       |
```

---

## Implementation Notes

### Client Implementation Checklist

1. [ ] WebSocket connection management with reconnection
2. [ ] JWT token handling and refresh
3. [ ] Message serialization/deserialization
4. [ ] Offline queue with persistence
5. [ ] Conflict detection and notification
6. [ ] Presence updates (optional)
7. [ ] Rate limiting handling

### Server Implementation Checklist

1. [ ] WebSocket server with authentication
2. [ ] Session management (multiple devices)
3. [ ] jj integration for merging
4. [ ] Conflict detection and broadcast
5. [ ] Offline queue reconciliation
6. [ ] Rate limiting
7. [ ] Horizontal scaling (WebSocket sticky sessions)

---

## Future Considerations

- **End-to-end encryption**: For enterprise customers
- **Selective sync**: Sync only certain directories
- **Large file handling**: Git LFS-style pointer files
- **Binary file support**: Special handling for images, etc.

---

## Changelog

| Date | Change |
|------|--------|
| 2026-02-03 | Initial protocol design |
