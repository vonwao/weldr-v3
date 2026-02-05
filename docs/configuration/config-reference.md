# Configuration Reference

## Project Config

Located at `.weldr/config.json` in your project.

```json
{
  "version": 1,
  "project": {
    "name": "my-project",
    "id": "proj_abc123"
  },
  "sync": {
    "url": "ws://localhost:9876",
    "token": "your-token"
  },
  "watch": {
    "ignore": [
      "node_modules",
      ".git",
      "dist"
    ]
  }
}
```

### Fields

| Field | Type | Description |
|-------|------|-------------|
| `version` | number | Config version (always 1) |
| `project.name` | string | Human-readable project name |
| `project.id` | string | Unique project identifier |
| `sync.url` | string | WebSocket URL of sync server |
| `sync.token` | string | Authentication token |
| `watch.ignore` | string[] | Glob patterns to ignore |

## Server Config

The server is configured via CLI flags or environment variables.

### CLI Flags

| Flag | Env Var | Description |
|------|---------|-------------|
| `--port` | `PORT` | Server port (default: 8080) |
| `--host` | `HOST` | Bind address (default: 0.0.0.0) |
| `--auth-keys` | `WELDR_AUTH_KEYS` | Comma-separated auth keys |
| `--db-path` | `WELDR_DB_PATH` | SQLite database path |

### Example

```bash
# Via flags
weldr server --port 9876 --auth-keys "key1,key2"

# Via environment
export PORT=9876
export WELDR_AUTH_KEYS="key1,key2"
weldr server
```

## Daemon Config

The daemon reads from `.weldr/config.json` but can be overridden via CLI:

```bash
# Use config file
weldr daemon

# Override sync settings
weldr daemon --sync-url ws://other-server:9876 --sync-token "override-token"
```

## Ignore Patterns

The `watch.ignore` array uses glob patterns:

```json
{
  "watch": {
    "ignore": [
      "node_modules",
      "*.log",
      ".env*",
      "dist/**"
    ]
  }
}
```

Default ignores (always applied):
- `.git`
- `.jj`
- `.weldr`
