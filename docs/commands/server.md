# weldr server

Run a sync server for multi-machine collaboration.

## Usage

```bash
weldr server [options]
```

## What It Does

1. Accepts WebSocket connections from daemons
2. Broadcasts changes to all connected clients
3. Persists change history to SQLite

## Options

| Option | Description |
|--------|-------------|
| `--port <port>` | Port to listen on (default: 8080) |
| `--host <host>` | Host to bind to (default: 0.0.0.0) |
| `--auth-keys <keys>` | Comma-separated list of valid API keys |
| `--db-path <path>` | SQLite database path (default: ./weldr-server.db) |
| `--help` | Show help |

## Examples

```bash
# Local testing
weldr server --port 9876 --auth-keys "test-key"

# Multiple keys
weldr server --port 9876 --auth-keys "key1,key2,key3"

# Custom database location
weldr server --port 9876 --auth-keys "key" --db-path /data/weldr.db
```

## Output

```
Database: /path/to/weldr-server.db
Auth keys: 3
Mock sync server listening on ws://0.0.0.0:9876
```

## Environment Variables

| Variable | Description |
|----------|-------------|
| `WELDR_AUTH_KEYS` | Comma-separated auth keys |
| `WELDR_DB_PATH` | Database file path |
| `PORT` | Server port |

## Database

The server uses SQLite to persist:
- Project metadata
- Change history
- Client connection state

This enables:
- Reconnecting clients to replay missed changes
- Server restarts without data loss

## Production Notes

- Use a reverse proxy (nginx, Caddy) for TLS
- Consider PM2 or systemd for process management
- Back up the SQLite database regularly
