# WELDR v3

**Team + AI collaboration with automatic branch merging.**

A local agent that watches files, uses jj (Jujutsu) for version control, and syncs with a cloud service. Works with any editor.

## Quick Context

- **Architecture:** Local daemon + cloud sync + jj under the hood
- **Decisions:** See `docs/DECISIONS.md` for all architectural choices
- **Current phase:** Building the local agent MVP

## Task Completion Protocol

Before marking any task as complete:

1. **Run tests:** `pnpm test` (once test infrastructure exists)
2. **Type check:** `pnpm typecheck` (once TypeScript is set up)
3. **Verify artifacts:** Check that files listed in the task exist
4. **Commit:** Use the exact commit message from the task spec

If validation fails, fix issues before declaring done.

## Project Structure

```
weldr-v3/
├── docs/                    # Design docs and decisions
│   ├── DECISIONS.md         # Locked architectural decisions
│   ├── ARCHITECTURE-DISCUSSION.md
│   └── ...
├── src/                     # Source code (to be created)
│   ├── cli/                 # CLI commands (commander.js)
│   ├── watcher/             # File watcher (chokidar)
│   ├── jj/                  # jj client wrapper
│   ├── sync/                # Cloud sync client
│   ├── daemon/              # Background daemon
│   └── types/               # TypeScript types
├── tests/                   # Test files
├── TASKS.md                 # Task queue
└── AGENT.md                 # This file
```

## Tech Stack

- **Language:** TypeScript (ES modules, Node.js)
- **CLI:** commander.js
- **File watching:** chokidar
- **WebSocket:** ws
- **Testing:** vitest
- **Version control:** jj (Jujutsu)

## Conventions

- Use ES modules (`import`/`export`)
- Async/await over callbacks
- Classes for stateful services (FileWatcher, JjClient, SyncClient)
- Types in separate files or co-located with implementation
- Tests next to source files (*.test.ts)

## Key Design Decisions

From `docs/DECISIONS.md`:

| Decision | Choice |
|----------|--------|
| Sync trigger | Debounced 5s |
| Merge authority | Server-side |
| Offline mode | Queue + sync on reconnect |
| jj exposure | Hidden + escape hatch |
| Conflict handling | Non-blocking + badge |
| Git interop | jj colocate |
| AI integration | AI clone on cloud |

## Reference Docs

- `docs/DECISIONS.md` — Why we made certain choices
- `docs/EXPLORATION.md` — Architecture options considered
- `docs/COMPETITIVE-ANALYSIS.md` — Market landscape
- `docs/USER-JOURNEYS.md` — User experience goals
