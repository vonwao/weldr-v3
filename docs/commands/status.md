# weldr status

Show current project and sync status.

## Usage

```bash
weldr status
```

## Output

```
JJ status        clean
Sync status      connected
Pending changes  0
Last sync        2024-02-04T18:30:00Z
```

## Fields

| Field | Description |
|-------|-------------|
| `JJ status` | `clean` or `dirty` — whether there are uncommitted changes |
| `Sync status` | Connection state (`connected`, `disconnected`, `local-only`) |
| `Pending changes` | Number of local changes not yet synced |
| `Last sync` | Timestamp of last successful sync |

## Examples

```bash
# Project with unsynced changes
$ weldr status
JJ status        dirty
Sync status      connected
Pending changes  3
Last sync        2024-02-04T18:25:00Z

# Local-only (no sync configured)
$ weldr status
JJ status        clean
Sync status      local-only
Pending changes  0
Last sync        never

# Offline
$ weldr status
JJ status        dirty
Sync status      disconnected
Pending changes  12
Last sync        2024-02-04T17:00:00Z
```

## Notes

- Run from within a weldr-initialized project
- Shows daemon status if daemon is running
