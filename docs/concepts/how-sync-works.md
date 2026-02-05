# How Sync Works

weldr uses a simple but powerful sync model based on change broadcasting.

## The Flow

```
┌─────────────┐     ┌─────────────┐     ┌─────────────┐
│  Client A   │     │   Server    │     │  Client B   │
│   daemon    │     │             │     │   daemon    │
└──────┬──────┘     └──────┬──────┘     └──────┬──────┘
       │                   │                   │
       │ 1. File change    │                   │
       │ 2. jj commit      │                   │
       │ 3. sync_request ──┼──►                │
       │                   │ 4. Store change   │
       │                   │ 5. sync_push ─────┼──►
       │                   │                   │ 6. Apply change
       │                   │                   │ 7. jj import
```

## Key Concepts

### Changes
A **change** is a bundle of file modifications:
- Unique ID
- Parent change ID(s)
- JJ diff bundle (base64)
- Author, timestamp, description

### Projects
Changes are scoped to a **project** — identified by a project ID. Clients subscribe to projects they care about.

### Sync Messages

| Message | Direction | Purpose |
|---------|-----------|---------|
| `auth` | client → server | Authenticate with token |
| `subscribe` | client → server | Start receiving changes for a project |
| `sync_request` | client → server | Send a new change |
| `sync_response` | server → client | Acknowledge change received |
| `sync_push` | server → client | Broadcast change to subscribers |

## Conflict Resolution

weldr relies on **Jujutsu (jj)** for merge conflict resolution:

1. Most changes merge automatically (different files, or non-overlapping edits)
2. True conflicts are marked in files with conflict markers
3. Users resolve conflicts in their editor
4. Resolution becomes a new change that syncs

## Offline Support

When disconnected:
1. Local changes continue to be tracked by jj
2. Changes queue in memory
3. On reconnect, `pending_sync_request` sends all queued changes
4. Server replays any missed changes to the client

## Persistence

The server persists all changes to SQLite:
- Survives server restarts
- Enables reconnecting clients to catch up
- Provides audit trail of all changes

## Security

- All connections require a valid auth token
- Tokens are validated on connection
- No per-project permissions (yet) — token grants access to all projects
