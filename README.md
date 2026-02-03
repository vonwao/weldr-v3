# WELDR v3

**Team + AI collaboration with automatic branch merging.**

WELDR is a local agent that watches your files, automatically commits changes using [jj (Jujutsu)](https://martinvonz.github.io/jj/), and syncs with a cloud service. Works with any editor.

## Features

- **Automatic commits** - Never lose work, every change is versioned
- **Debounced saves** - Smart batching prevents commit spam
- **Git compatible** - Colocates with existing git repos
- **Editor agnostic** - Works with VS Code, Vim, Emacs, anything
- **Conflict-friendly** - Non-blocking conflict handling
- **Powerful history** - jj's undo and rebase at your fingertips

## Quick Start

```bash
# Install dependencies
pnpm install

# Navigate to your project
cd /path/to/your/project

# Initialize WELDR
pnpm weldr init

# Start watching (runs in foreground)
pnpm weldr daemon
```

In another terminal:

```bash
# Check status anytime
pnpm weldr status
```

## How It Works

```
┌─────────────┐     ┌──────────────┐     ┌─────────────┐
│   Editor    │────▶│   WELDR      │────▶│     jj      │
│  (any)      │     │   Daemon     │     │  (commits)  │
└─────────────┘     └──────────────┘     └─────────────┘
                           │
                    5s debounce
                           │
                    ┌──────▼──────┐
                    │ Auto-commit │
                    │ "3 files"   │
                    └─────────────┘
```

1. You edit files in your favorite editor
2. WELDR daemon watches for changes
3. After 5 seconds of quiet, changes are committed
4. Your work is always saved, always versioned

## Commands

| Command | Description |
|---------|-------------|
| `weldr init` | Initialize WELDR in current directory |
| `weldr daemon` | Start file watcher and auto-commits |
| `weldr status` | Show repository and sync status |

## Configuration

After `weldr init`, configure in `.weldr/config.json`:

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

## Documentation

- **[Local Usage Guide](docs/LOCAL-USAGE.md)** - Detailed usage instructions
- **[Architecture Decisions](docs/DECISIONS.md)** - Why we built it this way

## Requirements

- Node.js 18+
- [jj (Jujutsu)](https://martinvonz.github.io/jj/latest/install/) installed

## Development

```bash
# Install dependencies
pnpm install

# Run tests
pnpm test

# Type check
pnpm typecheck

# Build
pnpm build
```

## Tech Stack

- **TypeScript** - Type-safe development
- **commander.js** - CLI framework
- **chokidar** - File watching
- **vitest** - Testing
- **jj** - Version control backend

## License

MIT
