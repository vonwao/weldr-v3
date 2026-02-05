# Quickstart

Get weldr running in 5 minutes.

## 1. Initialize Your Project

```bash
cd your-project
weldr init
```

This creates:
- `.weldr/` — config directory
- Initializes jj (Jujutsu) for version control
- Enables git colocation (works alongside .git)

## 2. Start the Daemon

```bash
weldr daemon
```

The daemon:
- Watches for file changes
- Auto-commits changes to jj
- Shows status in terminal

## 3. Check Status

```bash
weldr status
```

Output:
```
JJ status        clean
Sync status      local-only
Pending changes  0
Last sync        never
```

## With Cloud Sync

To sync across machines, add a sync server:

```bash
# Terminal 1: Start the server
weldr server --port 9876 --auth-keys "team-secret"

# Terminal 2: Start daemon with sync
weldr daemon --sync-url ws://localhost:9876 --sync-token "team-secret"
```

Now check status:
```
JJ status        clean
Sync status      connected
Pending changes  0
Last sync        2024-02-04T18:30:00Z
```

## Multi-Machine Setup

On Machine A:
```bash
weldr daemon --sync-url ws://your-server.com:9876 --sync-token "team-secret"
```

On Machine B:
```bash
weldr daemon --sync-url ws://your-server.com:9876 --sync-token "team-secret"
```

Changes on A appear on B within seconds.

## Next Steps

- [How Sync Works](../concepts/how-sync-works.md)
- [Command Reference](../commands/daemon.md)
