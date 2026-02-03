# WELDR v3 Smoke Test Checklist

Manual smoke test results for CLI v0.1.0.

## Test Environment

- **Date:** 2026-02-03
- **Platform:** macOS Darwin 24.6.0
- **Node:** v22.x
- **jj version:** 0.28.x

## 1. Fresh Install Test

```bash
# In project root
npm pack

# In a temp directory
cd /tmp && mkdir weldr-smoke-test && cd weldr-smoke-test
npm install -g /path/to/weldr-v3-0.1.0.tgz

# Verify installation
weldr --help
weldr --version
```

### Results

| Command | Status | Notes |
|---------|--------|-------|
| `npm pack` | PASS | Created weldr-v3-0.1.0.tgz (74.6 kB) |
| `npm install -g` | PASS | Installed 34 packages |
| `weldr --help` | PASS | Shows all commands and options |
| `weldr --version` | PASS* | Shows 0.0.0 (see Known Issues) |

## 2. Init Test

```bash
mkdir test-project && cd test-project
git init
weldr init
```

### Results

| Check | Status | Notes |
|-------|--------|-------|
| `.weldr/` created | PASS | Contains config.json |
| `jj init --colocate` | PASS | `.jj/` directory created |
| Config file valid | PASS | JSON with debounceMs, ignoredPatterns |
| Next steps shown | PASS | Clear instructions displayed |

### Output

```
Initialized JJ repo in /private/tmp/weldr-init-test.
Colocation: enabled.
Created config at /private/tmp/weldr-init-test/.weldr/config.json.
Next steps:
1. Run `weldr daemon` to start watching for changes.
2. Run `weldr status` to check project status.
```

## 3. Daemon Test

```bash
weldr daemon &
echo "test content" > test.txt
sleep 7  # Wait for 5s debounce + buffer
jj log
```

### Results

| Check | Status | Notes |
|-------|--------|-------|
| Daemon starts | PASS | Shows "WELDR daemon running" message |
| File change detected | PASS | Watcher picks up test.txt |
| Auto-commit after debounce | PASS | Commits after ~5s idle |
| Commit message | PASS | "Auto-commit: 2 file changes" |
| Clean shutdown | PASS | Responds to SIGTERM |

### Output

```
WELDR daemon running. Watching /private/tmp/weldr-init-test. Press Ctrl+C to stop.
Auto-committed 2 file(s) as ruvkrnrpkwyomsktvxsqnmtkoovlxwzy.
```

## 4. Status Test

```bash
weldr status
```

### Results

| Check | Status | Notes |
|-------|--------|-------|
| JJ status | PASS | Shows "clean" |
| Sync status | PASS | Shows "disconnected" (expected) |
| Pending changes | PASS | Shows "0" |
| Last sync | PASS | Shows "never" |

### Output

```
JJ status: clean
Sync status: disconnected
Pending changes: 0
Last sync: never
```

## Known Issues

### 1. Version Display Shows 0.0.0

**Severity:** Low
**Impact:** Cosmetic only

The `weldr --version` command shows `0.0.0` instead of `0.1.0` from package.json. This happens because the bundled CLI tries to read `package.json` relative to the source file using `import.meta.url`, but after bundling with tsup, the path resolution doesn't work correctly.

**Workaround:** None needed - version info is cosmetic.

**Fix:** Could inject version at build time or use a different approach to read the version.

## Test Summary

| Test | Result |
|------|--------|
| Fresh Install | PASS |
| Init | PASS |
| Daemon | PASS |
| Status | PASS |

**Overall: PASS**

All core functionality works as expected. The CLI is ready for use.

## Cleanup

```bash
# Uninstall global package
npm uninstall -g weldr-v3

# Remove test directories
rm -rf /tmp/weldr-smoke-test /tmp/weldr-init-test

# Remove tarball from project
rm weldr-v3-0.1.0.tgz
```
