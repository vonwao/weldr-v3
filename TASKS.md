# Tasks — weldr-v3

Local agent + jj + cloud sync for team collaboration.

## 🏁 Milestone 1: Project Foundation

### T1: Project scaffolding @codex ✅ (done: 2026-02-03, 1770d6e)
**Depends:** (none)
**Artifacts:** package.json, tsconfig.json, src/, vitest.config.ts
**Commit:** `chore: initialize weldr-v3 project`

Set up a TypeScript Node.js project:
- package.json with: typescript, vitest, chokidar, commander, ws
- tsconfig.json for Node.js (ES modules)
- src/ directory structure:
  - src/cli/
  - src/watcher/
  - src/jj/
  - src/sync/
  - src/types/
- vitest.config.ts
- .gitignore (node_modules, dist, .jj internal stuff)

### T2: Core types and interfaces @codex ✅ (done: 2026-02-03, d63585d)
**Depends:** T1
**Artifacts:** src/types/index.ts, src/types/events.ts, src/types/config.ts
**Commit:** `feat: core type definitions`

Define TypeScript types:
- WeldrConfig (project config)
- FileChange (add/modify/delete events)
- SyncStatus (connected/disconnected/syncing)
- JjStatus (clean/dirty/conflicts)

---
🎯 **Milestone 1 complete:** Project structure ready, types defined

## 🏁 Milestone 2: File Watching

### T3: FileWatcher class @codex ✅ (done: 2026-02-03, 60960a1)
**Depends:** T2
**Artifacts:** src/watcher/FileWatcher.ts, src/watcher/FileWatcher.test.ts
**Commit:** `feat: file watcher with debouncing`

Create FileWatcher using chokidar:
- Watch project directory recursively
- Debounce changes (configurable, default 5s)
- Ignore patterns: node_modules, .git, .jj, dist
- Emit events: FileChange[]
- Methods: start(), stop(), onChanges(callback)

Include tests for:
- Detecting file add/change/delete
- Debouncing (multiple rapid changes → single event)
- Ignore patterns working

### T4: Watcher integration tests @codex ✅ (done: 2026-02-03, f97700d)
**Depends:** T3
**Artifacts:** src/watcher/FileWatcher.integration.test.ts
**Commit:** `test: watcher integration tests`

Integration tests that:
- Create temp directory
- Make actual file changes
- Verify events are emitted correctly
- Test debouncing with real timers

---
🎯 **Milestone 2 complete:** File watcher works reliably

## 🏁 Milestone 3: jj Integration

### T5: Research jj programmatic API @claude [research] ✅ (done: 2026-02-03, 10fc0af)
**Depends:** T1
**Artifacts:** docs/JJ-API.md
**Commit:** `docs: jj API research`

Figure out how to use jj from Node.js:
- Available CLI commands and their JSON outputs
- How to: init, status, commit, diff, log, undo
- How conflicts are represented
- How to detect if repo is jj-enabled
- colocate mode behavior
- Error handling patterns

Document findings with code examples.

### T6: JjClient class @codex ✅ (done: 2026-02-03, 642f4e3)
**Depends:** T5
**Artifacts:** src/jj/JjClient.ts, src/jj/types.ts, src/jj/JjClient.test.ts
**Commit:** `feat: jj client wrapper`

Implement JjClient based on research:
- exec() helper for running jj commands
- status() → JjStatus
- commit(message) → CommitResult
- log(limit) → Commit[]
- diff() → FileDiff[]
- undo() → void
- isJjRepo() → boolean

Use JSON output where available. Parse text output otherwise.

### T7: jj init and colocate handling @codex ✅ (done: 2026-02-03, 8d2f04b)
**Depends:** T6
**Artifacts:** src/jj/init.ts
**Commit:** `feat: jj init with colocate support`

Handle project initialization:
- init(path, options) → creates jj repo
- Support colocate mode (jj + git together)
- Detect existing git repo and offer to colocate
- Handle already-initialized case gracefully

---
🎯 **Milestone 3 complete:** Can interact with jj programmatically

## 🏁 Milestone 4: CLI Foundation

### T8: CLI structure with commander @codex ✅ (done: 2026-02-03, ebc7f5e)
**Depends:** T2
**Artifacts:** src/cli/index.ts, src/cli/commands/index.ts
**Commit:** `feat: CLI entry point`

Set up CLI using commander.js:
- Main entry point: src/cli/index.ts
- Commands loaded from src/cli/commands/
- --version, --help working
- Global options: --verbose, --config

### T9: weldr init command @codex ✅ (done: 2026-02-03, d1110e6)
**Depends:** T7, T8
**Artifacts:** src/cli/commands/init.ts
**Commit:** `feat: weldr init command`

`weldr init` command:
- Initialize jj in current directory (colocate if git exists)
- Create .weldr/config.json with defaults
- Print success message with next steps

### T10: weldr status command @codex ✅ (done: 2026-02-03, 89dd4ed)
**Depends:** T6, T8
**Artifacts:** src/cli/commands/status.ts
**Commit:** `feat: weldr status command`

`weldr status` command:
- Show jj status (clean/dirty/conflicts)
- Show sync status (connected/disconnected)
- Show pending changes count
- Show last sync time

### T11: weldr daemon command @codex ✅ (done: 2026-02-03, 8962397)
**Depends:** T3, T6, T8
**Artifacts:** src/cli/commands/daemon.ts, src/daemon/index.ts
**Commit:** `feat: weldr daemon command`

`weldr daemon` command:
- Start file watcher
- On changes: create jj commit (auto-commit)
- Run in foreground (background mode later)
- Graceful shutdown on SIGINT/SIGTERM

---
🎯 **Milestone 4 complete:** Local CLI works (init, status, daemon)

## 🏁 Milestone 5: Local Testing

### T12: End-to-end local tests @claude ✅ (done: 2026-02-03, ca2cdca)
**Depends:** T9, T10, T11
**Artifacts:** tests/e2e/local.test.ts
**Commit:** `test: local e2e tests`

Integration tests for local workflow:
1. weldr init in temp directory
2. Create files, verify jj tracks them
3. Start daemon, make changes
4. Verify auto-commits happen
5. weldr status shows correct state

### T13: Documentation for local usage @claude [research] ✅ (done: 2026-02-03, f00ddf6)
**Depends:** T11
**Artifacts:** docs/LOCAL-USAGE.md, README.md
**Commit:** `docs: local usage guide`

Document how to use weldr locally:
- Installation
- Initializing a project
- Running the daemon
- Checking status
- How auto-commits work

---
🎯 **Milestone 5 complete:** Local agent fully functional and documented

## 🏁 Milestone 6: Cloud Sync Protocol

### T14: Design sync protocol @claude [research] ✅ (done: 2026-02-03, b117362)
**Depends:** T13
**Artifacts:** docs/SYNC-PROTOCOL.md
**Commit:** `docs: sync protocol design`

Design the sync protocol:
- WebSocket or HTTP? (recommend WebSocket)
- Message format (JSON)
- Authentication flow
- Change format (diffs? full files? jj native?)
- Conflict handling at protocol level
- Reconnection strategy

### T15: SyncClient class @codex ✅ (done: 2026-02-03, 42e38b9)
**Depends:** T14
**Artifacts:** src/sync/SyncClient.ts, src/sync/types.ts, src/sync/SyncClient.test.ts
**Commit:** `feat: sync client`

Implement SyncClient based on protocol design:
- connect(url, token) → WebSocket connection
- send(changes) → void
- onReceive(callback) → void
- disconnect() → void
- Automatic reconnection with backoff
- Event emitter for status changes

### T16: Integrate sync into daemon @codex ✅ (done: 2026-02-03, 2ff45ba)
**Depends:** T11, T15
**Artifacts:** src/daemon/sync-integration.ts
**Commit:** `feat: daemon sync integration`

Connect SyncClient to daemon:
- On file change → commit → send to cloud
- On receive from cloud → apply changes locally
- Handle offline queueing (store pending, send on reconnect)

---
🎯 **Milestone 6 complete:** Client can sync with cloud (cloud not built yet)

## 🏁 Milestone 7: Mock Cloud Server

### T17: Mock sync server @claude [use-subagents] ✅ (done: 2026-02-03, 8f4c898)
**Depends:** T15
**Artifacts:** src/server/index.ts, src/server/handlers.ts, src/server/store.ts
**Commit:** `feat: mock sync server`

Build a simple WebSocket server for testing:
- Accept connections
- Receive changes, store in memory
- Broadcast to other connected clients
- No persistence (mock only)

**Parallel sub-tasks:**
- WebSocket server setup
- Message handlers
- In-memory state store
- Client tracking

### T18: Multi-client sync test @claude ✅ (done: 2026-02-03, 144f699)
**Depends:** T16, T17
**Artifacts:** tests/e2e/sync.test.ts
**Commit:** `test: multi-client sync e2e`

Test two clients syncing through mock server:
1. Start mock server
2. Client A connects, makes change
3. Client B connects, receives change
4. Client B makes change
5. Client A receives change
6. Verify both have same state

---
🎯 **Milestone 7 complete:** Basic sync working between clients

## 🏁 Milestone 8: Shippable CLI

### T19: Build system and packaging @codex ✅ (done: 2026-02-03, 633e709)
**Depends:** T18
**Artifacts:** package.json (modified), tsup.config.ts, src/cli/index.ts (modified)
**Commit:** `chore: add build system and bin entry`

Make weldr installable and runnable:

1. Add tsup for building:
   ```bash
   pnpm add -D tsup
   ```

2. Add build script to package.json:
   ```json
   {
     "scripts": {
       "build": "tsup src/cli/index.ts --format esm --dts"
     }
   }
   ```

3. Add bin entry:
   ```json
   {
     "bin": {
       "weldr": "./dist/index.js"
     }
   }
   ```

4. Add shebang to CLI entry point:
   ```typescript
   #!/usr/bin/env node
   ```

5. Verify it works:
   ```bash
   pnpm build
   pnpm link --global
   weldr --help
   ```

### T20: Friendly CLI output @codex ✅ (done: 2026-02-03, c04d588)
**Depends:** T19
**Artifacts:** src/cli/utils/output.ts, src/cli/commands/*.ts (modified)
**Commit:** `feat: friendly CLI output with colors and spinners`

Add user-friendly output:

1. Add ora for spinners and chalk for colors:
   ```bash
   pnpm add ora chalk
   ```

2. Create output utilities (src/cli/utils/output.ts):
   - `info(msg)` - blue text
   - `success(msg)` - green with ✓
   - `error(msg)` - red with ✗
   - `warn(msg)` - yellow with ⚠
   - `spinner(msg)` - animated spinner

3. Update commands:
   - `weldr init` → spinner while initializing, success message
   - `weldr daemon` → show "Watching for changes..." with file count
   - `weldr status` → colored status table

4. Daemon should show activity:
   ```
   ✓ Watching /path/to/project (23 files)
   ● Change detected: src/index.ts
   ● Change detected: src/utils.ts
   ✓ Committed: "2 files changed" (abc123)
   ```

### T21: Error handling and prerequisites @codex ✅ (done: 2026-02-03, 897cb4a)
**Depends:** T20
**Artifacts:** src/cli/utils/prerequisites.ts, src/cli/commands/*.ts (modified)
**Commit:** `feat: prerequisite checks and helpful errors`

Handle errors gracefully:

1. Create prerequisite checker (src/cli/utils/prerequisites.ts):
   - `checkJjInstalled()` - verify jj is in PATH
   - `checkNodeVersion()` - require Node 18+
   - `checkWritePermissions(dir)` - can write to project dir

2. Run checks on init/daemon start:
   ```
   ✗ jj is not installed
     
     Install jj: https://martinvonz.github.io/jj/latest/install/
     
     macOS:  brew install jj
     Linux:  cargo install jj-cli
   ```

3. Handle common errors:
   - Directory not a git/jj repo → suggest `weldr init`
   - Permission denied → show which file/dir
   - Port in use (for future server) → suggest different port
   - jj command failed → show jj's error message

4. Add `--verbose` flag for debug output

### T22: Manual smoke test @claude ✅ (done: 2026-02-03, a8317a3)
**Depends:** T21
**Artifacts:** docs/SMOKE-TEST.md
**Commit:** `docs: smoke test checklist`

Create and run smoke test checklist:

1. Fresh install test:
   ```bash
   # In a temp directory
   npm pack /path/to/weldr-v3
   npm install -g weldr-v3-0.1.0.tgz
   weldr --help
   weldr --version
   ```

2. Init test:
   ```bash
   mkdir test-project && cd test-project
   git init
   weldr init
   # Verify .weldr/ created
   # Verify jj initialized (colocate)
   ```

3. Daemon test:
   ```bash
   weldr daemon &
   echo "test" > test.txt
   sleep 6
   jj log  # Should show commit
   ```

4. Status test:
   ```bash
   weldr status
   # Should show clean output
   ```

5. Document any issues found

---
🎯 **Milestone 8 complete:** CLI is installable, user-friendly, and tested

## 🏁 Milestone 9: M10 Lite (Persistent Sync Server)

Minimum viable cloud sync — enough for a small team to collaborate.

### T23: SQLite schema and persistence layer @codex ✅ (done: 2026-02-04, 39b3b8a)
**Depends:** T18
**Artifacts:** src/server/db.ts, src/server/schema.ts, src/server/migrations/
**Commit:** `feat: SQLite persistence layer`

Add SQLite database for server state:

1. Schema:
   ```sql
   CREATE TABLE projects (
     id TEXT PRIMARY KEY,
     name TEXT,
     created_at INTEGER,
     head_change_id TEXT
   );
   
   CREATE TABLE changes (
     id TEXT PRIMARY KEY,
     project_id TEXT REFERENCES projects(id),
     change_id TEXT,
     parent_ids TEXT, -- JSON array
     message TEXT,
     author TEXT,
     timestamp INTEGER,
     data TEXT -- JSON blob
   );
   
   CREATE TABLE clients (
     id TEXT PRIMARY KEY,
     project_id TEXT,
     user_id TEXT,
     last_seen INTEGER
   );
   ```

2. Use better-sqlite3 (synchronous, fast)
3. Store db at `./weldr-server.db` or configurable path
4. Initialize on server start

### T24: Migrate handlers to use persistence @codex ✅ (done: 2026-02-04, 313a077)
**Depends:** T23
**Artifacts:** src/server/handlers.ts (modified), src/server/store.ts (modified)
**Commit:** `feat: persist changes to SQLite`

Update server handlers:
1. On `sync_request`: save change to SQLite
2. On connect: load project state from SQLite
3. On reconnect: send missed changes since last seen
4. Keep in-memory store for active connections, SQLite for persistence

### T25: API key authentication @codex ✅ (done: 2026-02-04, a363f30)
**Depends:** T23
**Artifacts:** src/server/auth.ts, src/server/index.ts (modified)
**Commit:** `feat: API key authentication`

Add simple auth:
1. Config: `auth.keys` array in server config or env var `WELDR_API_KEYS`
2. Validate token on WebSocket connect
3. Reject with 4003 if invalid
4. Allow multiple keys (one per user/device)

Format: `ws://server:8080?token=abc123`

### T26: `weldr server` CLI command @codex ✅ (done: 2026-02-04, 66b837b)
**Depends:** T24, T25
**Artifacts:** src/cli/commands/server.ts, src/cli/index.ts (modified)
**Commit:** `feat: weldr server command`

Add `weldr server` command:
```bash
weldr server [options]
  --port <port>      Port to listen on (default: 8080)
  --host <host>      Host to bind to (default: 0.0.0.0)
  --db <path>        SQLite database path (default: ./weldr-server.db)
  --auth-keys <keys> Comma-separated API keys (or use WELDR_API_KEYS env)
```

Example:
```bash
weldr server --port 8080 --auth-keys "key1,key2"
```

### T27: Server persistence tests @codex ✅ (done: 2026-02-04, 3cad373)
**Depends:** T24
**Artifacts:** tests/server/persistence.test.ts
**Commit:** `test: server persistence tests`

Test scenarios:
1. Server restart — clients reconnect, no data lost
2. Client reconnect — receives missed changes
3. Multiple projects — isolated correctly
4. Large change history — performance acceptable

### T28: Two-client sync e2e test with persistence @claude ✅ (done: 2026-02-04, 621cb68)
**Depends:** T26, T27
**Artifacts:** tests/e2e/persistent-sync.test.ts
**Commit:** `test: persistent sync e2e`

Full integration test:
1. Start server with SQLite
2. Client A connects, makes changes
3. Server restarts
4. Client B connects, receives A's changes
5. Both make changes, verify sync
6. Verify SQLite has all changes

---
🎯 **Milestone 9 complete:** Server persists data, survives restarts, supports auth

## Future Milestones (Not Yet Detailed)

## 🏁 Milestone 10: Conflict Handling
- Detect jj conflicts
- Surface in CLI
- Resolution helpers

## 🏁 Milestone 11: Web Dashboard
- Project view
- Team activity
- Conflict resolution UI

## 🏁 Milestone 12: AI Integration
- Task queue
- AI worker service
- Review/accept/revert flow

---

## In Progress

## Done

