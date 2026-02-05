# weldr

> **Team + AI collaboration with automatic merging**

weldr lets multiple developers and AI agents edit the same codebase simultaneously — without branches, without merge conflicts, without PRs.

## How It Works

1. **Local daemon** watches your project for file changes
2. **Jujutsu (jj)** tracks changes with automatic commits
3. **Sync server** broadcasts changes to all connected clients
4. **Automatic merging** — jj handles conflicts intelligently

```
Developer A (VS Code)     AI Agent (Claude)     Developer B (Cursor)
        │                       │                       │
        └───────────┬───────────┴───────────┬───────────┘
                    │                       │
              weldr daemon              weldr daemon
                    │                       │
                    └─────── sync ──────────┘
                              │
                        weldr server
                              │
                           SQLite
```

## Quick Start

```bash
# Install
npm install -g weldr

# Initialize a project
cd your-project
weldr init

# Start the daemon (watches for changes)
weldr daemon

# Or with cloud sync
weldr daemon --sync-url ws://your-server:9876 --sync-token your-token
```

## Features

- ✅ **No branches** — everyone works on the same timeline
- ✅ **No merge conflicts** — jj auto-merges most changes
- ✅ **Works with any editor** — VS Code, Cursor, Vim, etc.
- ✅ **AI-friendly** — agents can edit without coordination
- ✅ **Offline-capable** — sync when you reconnect
- ✅ **Self-hostable** — run your own sync server

## When to Use weldr

**Good for:**
- Small teams (2-10 people)
- AI-assisted development
- Rapid prototyping
- Pair programming across machines

**Not for:**
- Large teams with formal code review
- Strict access control requirements
- Projects requiring branch-based workflows

## Next Steps

- [Installation Guide](getting-started/installation.md)
- [5-Minute Quickstart](getting-started/quickstart.md)
- [How Sync Works](concepts/how-sync-works.md)
