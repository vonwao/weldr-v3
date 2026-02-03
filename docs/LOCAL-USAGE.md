# Local Usage Guide

This guide covers how to use WELDR locally for automatic version control of your projects.

## Prerequisites

- **Node.js** 18+ installed
- **jj (Jujutsu)** installed ([installation guide](https://martinvonz.github.io/jj/latest/install/))
- A project directory you want to track

## Installation

```bash
# Clone the repository
git clone https://github.com/your-org/weldr-v3.git
cd weldr-v3

# Install dependencies
pnpm install

# Build the project
pnpm build

# Link globally (optional, for `weldr` command)
pnpm link --global
```

Or run directly with:

```bash
npx weldr <command>
```

## Quick Start

```bash
# 1. Navigate to your project
cd /path/to/your/project

# 2. Initialize WELDR
weldr init

# 3. Start the daemon
weldr daemon

# 4. Check status (in another terminal)
weldr status
```

That's it! WELDR will now automatically commit your changes.

## Commands

### `weldr init`

Initializes WELDR in your project directory.

```bash
weldr init
```

**What it does:**

1. Creates a `.weldr/` directory with configuration
2. Initializes jj (Jujutsu) version control
3. If a git repository exists, offers to colocate jj with git

**Output:**

```
✓ WELDR initialized

  Project root:    /path/to/project
  Debounce:        5000ms
  JJ colocate:     true

Next steps:
  1. Run 'weldr daemon' to start watching files
  2. Run 'weldr status' to check repository state
```

**Configuration created:** `.weldr/config.json`

```json
{
  "projectRoot": "/path/to/project",
  "debounceMs": 5000,
  "ignorePatterns": [
    "**/node_modules/**",
    "**/.git/**",
    "**/.jj/**",
    "**/dist/**"
  ],
  "jj": {
    "colocate": true
  }
}
```

### `weldr daemon`

Starts the background file watcher and auto-commit service.

```bash
weldr daemon
```

**Options:**

- `--config <path>` - Specify a custom config file path

**What it does:**

1. Watches your project for file changes
2. Batches changes within a 5-second debounce window
3. Automatically commits changes to jj
4. Handles conflicts gracefully (non-blocking)

**Output:**

```
Starting WELDR daemon...
  Project root: /path/to/project
  Debounce: 5000ms

Watching for changes... (Ctrl+C to stop)

[12:34:56] File changed: src/index.ts
[12:35:01] Auto-commit: 1 file change (change: abc123)
[12:35:15] Files changed: src/utils.ts, src/types.ts
[12:35:20] Auto-commit: 2 file changes (change: def456)
```

**Stopping the daemon:**

Press `Ctrl+C` for graceful shutdown. The daemon will:
1. Stop watching for new changes
2. Complete any pending commits
3. Clean up resources

### `weldr status`

Shows the current repository and sync status.

```bash
weldr status
```

**Output:**

```
WELDR Status
─────────────────────────────

Repository
  JJ status:      dirty
  Pending changes: 3

Sync
  Status:         disconnected
  Last sync:      never
```

**JJ Status Values:**

| Status | Meaning |
|--------|---------|
| `clean` | No uncommitted changes |
| `dirty` | Uncommitted changes exist |
| `conflicts` | Merge conflicts need resolution |
| `not-initialized` | jj not set up in this directory |

## How Auto-Commits Work

WELDR uses a debounced auto-commit strategy:

```
File change → Debounce (5s) → Batch commit
     ↓              ↑
More changes → Reset timer
```

**The flow:**

1. **File change detected** - WELDR notices you saved a file
2. **Debounce timer starts** - Waits 5 seconds for more changes
3. **More changes?** - Timer resets, accumulates changes
4. **Timer expires** - All accumulated changes committed together
5. **Smart commit message** - "Auto-commit: N file changes"

**Why 5 seconds?**

- Long enough to batch rapid saves (Cmd+S habits)
- Short enough to capture work frequently
- Configurable via `debounceMs` in config

**What gets ignored:**

By default, these patterns are ignored:
- `**/node_modules/**` - Dependencies
- `**/.git/**` - Git internals
- `**/.jj/**` - Jujutsu internals
- `**/dist/**` - Build output

Add custom patterns in `.weldr/config.json`:

```json
{
  "ignorePatterns": [
    "**/node_modules/**",
    "**/.git/**",
    "**/.jj/**",
    "**/dist/**",
    "**/*.log",
    "**/tmp/**"
  ]
}
```

## Configuration

### Config File Location

WELDR looks for `.weldr/config.json` by walking up the directory tree. This means you can run `weldr` commands from any subdirectory of your project.

### Configuration Options

```json
{
  "projectRoot": "/path/to/project",
  "debounceMs": 5000,
  "ignorePatterns": ["**/node_modules/**"],
  "sync": {
    "url": "wss://sync.weldr.dev",
    "token": "your-auth-token"
  },
  "jj": {
    "colocate": true
  }
}
```

| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `projectRoot` | string | cwd | Root directory to watch |
| `debounceMs` | number | 5000 | Milliseconds to wait before committing |
| `ignorePatterns` | string[] | (see above) | Glob patterns to ignore |
| `sync.url` | string | - | Cloud sync server URL |
| `sync.token` | string | - | Authentication token |
| `jj.colocate` | boolean | true | Enable git+jj colocation |

### State File

WELDR maintains state in `.weldr/state.json`:

```json
{
  "sync": {
    "status": "disconnected",
    "lastSyncTime": "2024-01-15T10:30:00Z"
  }
}
```

This file is managed automatically—don't edit it manually.

## Git Colocation

WELDR uses jj (Jujutsu) under the hood, but can coexist with git.

**What is colocation?**

When colocated, jj and git share the same repository:
- Git handles storage and remote operations
- jj handles local versioning and commits
- Changes appear in both systems

**Benefits:**

- Keep using git push/pull for remotes
- Use jj's powerful undo and conflict resolution
- Existing git workflows continue working

**When initializing:**

If WELDR detects an existing git repo, it asks:

```
Existing git repository detected.
Initialize jj colocated with git? (recommended) [Y/n]
```

Answer `Y` (or press Enter) to enable colocation.

## Handling Conflicts

WELDR handles conflicts gracefully:

1. **Conflicts detected** - Auto-commits pause
2. **Non-blocking** - You can keep working
3. **Badge notification** - Status shows "conflicts"
4. **Resolve manually** - Use jj commands to resolve
5. **Resume** - Auto-commits continue after resolution

Check for conflicts:

```bash
weldr status
```

Resolve with jj:

```bash
jj status          # See conflicted files
jj resolve         # Open resolution tool
jj squash          # Squash resolution into commit
```

## Accessing jj Directly

WELDR hides jj complexity, but provides an escape hatch for advanced users.

**View commit history:**

```bash
jj log
```

**Undo last operation:**

```bash
jj undo
```

**See current changes:**

```bash
jj diff
```

**Interactive operations:**

```bash
jj split    # Split a commit
jj squash   # Combine commits
jj rebase   # Reorder commits
```

See the [jj documentation](https://martinvonz.github.io/jj/latest/) for more.

## Troubleshooting

### "Not a WELDR project"

Run `weldr init` in your project root first.

### "jj not found"

Install jj: https://martinvonz.github.io/jj/latest/install/

### Daemon not detecting changes

1. Check ignore patterns in `.weldr/config.json`
2. Ensure you're saving files (not just typing)
3. Check that the file is in the project root

### Too many commits

Increase `debounceMs` in config:

```json
{
  "debounceMs": 10000
}
```

### Want to exclude more files

Add patterns to `ignorePatterns`:

```json
{
  "ignorePatterns": [
    "**/node_modules/**",
    "**/*.log",
    "**/coverage/**"
  ]
}
```

## Tips

1. **Run daemon in a dedicated terminal** - Or use a terminal multiplexer like tmux
2. **Check status periodically** - Especially before pushing
3. **Use jj for history exploration** - `jj log` is powerful
4. **Don't fear conflicts** - They're non-blocking and easy to resolve
5. **Customize debounce** - Find what works for your workflow
