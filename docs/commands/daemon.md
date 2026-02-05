# weldr daemon

Start the file watcher daemon.

## Usage

```bash
weldr daemon [options]
```

## What It Does

1. Watches for file changes in the project
2. Auto-commits changes to jj
3. Syncs with server (if configured)

## Options

| Option | Description |
|--------|-------------|
| `--sync-url <url>` | WebSocket URL of sync server (e.g., `ws://localhost:9876`) |
| `--sync-token <token>` | Authentication token for sync server |
| `--help` | Show help |

## Examples

```bash
# Local only (no sync)
weldr daemon

# With sync server
weldr daemon --sync-url ws://localhost:9876 --sync-token "my-token"

# Production server
weldr daemon --sync-url wss://sync.example.com --sync-token "$WELDR_TOKEN"
```

## Output

```
Sync server: ws://localhost:9876
✓ Watching for changes in /path/to/project (42 files)
[18:30:01] Change detected: src/index.ts
[18:30:01] Committed: abc1234
[18:30:02] Synced to server
```

## Sync States

| State | Meaning |
|-------|---------|
| `connected` | Connected to sync server |
| `disconnected` | Not connected (will retry) |
| `reconnecting` | Attempting to reconnect |
| `offline` | Gave up reconnecting |

## Environment Variables

| Variable | Description |
|----------|-------------|
| `WELDR_SYNC_URL` | Default sync URL |
| `WELDR_SYNC_TOKEN` | Default sync token |

## Notes

- Daemon runs in foreground (use `&` or tmux for background)
- Automatically reconnects if server restarts
- Queues changes while offline, syncs on reconnect
