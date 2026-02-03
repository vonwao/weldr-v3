# jj (Jujutsu) Programmatic API for Node.js

This document describes how to use jj from Node.js via CLI commands.

## Overview

jj does not have a native Node.js library. We interact with it by:
1. Spawning CLI commands via `child_process`
2. Using templates for structured (JSON) output
3. Parsing stdout/stderr and exit codes

## Key Concepts

### Change ID vs Commit ID
- **Change ID**: Stable identifier that follows a change through rewrites (e.g., `uuwnmxsn`)
- **Commit ID**: Git SHA that changes on any modification (e.g., `189d293a1061...`)

### Working Copy
jj automatically snapshots the working copy before each command. Changes appear immediately without staging.

## Detecting jj Repositories

```typescript
import { execSync } from 'child_process';

function isJjRepo(path: string): boolean {
  try {
    execSync(`jj root`, { cwd: path, stdio: 'pipe' });
    return true;
  } catch {
    return false;
  }
}

function getJjRoot(path: string): string | null {
  try {
    return execSync(`jj root`, { cwd: path, encoding: 'utf-8' }).trim();
  } catch {
    return null;
  }
}
```

## Initialization

### Create New Repository (Colocated with Git)

```bash
jj git init --colocate [path]
```

```typescript
import { execSync } from 'child_process';

function initJjRepo(path: string, colocate = true): void {
  const args = colocate ? '--colocate' : '--no-colocate';
  execSync(`jj git init ${args} "${path}"`, { stdio: 'pipe' });
}
```

### Colocation Mode

Colocated repos have both `.jj/` and `.git/` directories. This allows using both jj and git commands.

```bash
# Check colocation status
jj git colocation status

# Enable colocation on existing repo
jj git colocation enable

# Disable colocation
jj git colocation disable
```

**Output example (colocated):**
```
Workspace is currently colocated with Git.
Last imported/exported Git HEAD: 189d293a10610a8021b74149efa3b57893dace4f
```

## Status

```bash
jj status
```

**Output example:**
```
Working copy changes:
A test.txt
M other.txt
Working copy  (@) : uuwnmxsn 33f263d7 (no description set)
Parent commit (@-): zzzzzzzz 00000000 (empty) (no description set)
```

**With conflicts:**
```
The working copy has no changes.
Working copy  (@) : lzqlxmsw 2a83d009 (conflict) (empty) Merge
Parent commit (@-): nzklznuq 8d75d752 Branch A
Parent commit (@-): rvmkmklw 22d92485 Branch B
Warning: There are unresolved conflicts at these paths:
conflict.txt    2-sided conflict
```

## Log (History)

### Basic Log
```bash
jj log
```

### JSON Output (for programmatic use)
```bash
jj log -T 'json(self) ++ "\n"' --no-graph
```

**Output (newline-delimited JSON):**
```json
{"commit_id":"189d293a10610a8021b74149efa3b57893dace4f","parents":["0000000000000000000000000000000000000000"],"change_id":"uuwnmxsnnmmnztxkkqvlpnlqlkpkwvlm","description":"Initial commit\n","author":{"name":"","email":"","timestamp":"2026-02-03T13:07:25-05:00"},"committer":{"name":"","email":"","timestamp":"2026-02-03T13:07:36-05:00"}}
```

### Custom Template Fields
```bash
# Get specific fields
jj log -T 'change_id.short() ++ " " ++ commit_id.short() ++ " " ++ stringify(conflict) ++ " " ++ stringify(empty) ++ "\n"' --no-graph

# Check for conflicts
jj log -T 'if(conflict, "CONFLICT", "OK") ++ "\n"' --no-graph -r @
```

### Limit and Filter
```bash
# Limit results
jj log -n 10

# Filter by revision
jj log -r @      # Current working copy
jj log -r @-     # Parent of working copy
jj log -r ::@    # All ancestors of working copy
```

### TypeScript Parser
```typescript
interface JjCommit {
  commit_id: string;
  change_id: string;
  parents: string[];
  description: string;
  author: {
    name: string;
    email: string;
    timestamp: string;
  };
  committer: {
    name: string;
    email: string;
    timestamp: string;
  };
}

function parseJjLog(output: string): JjCommit[] {
  return output
    .trim()
    .split('\n')
    .filter(line => line.length > 0)
    .map(line => JSON.parse(line));
}

function getLog(cwd: string, limit?: number): JjCommit[] {
  const limitArg = limit ? `-n ${limit}` : '';
  const output = execSync(
    `jj log -T 'json(self) ++ "\\n"' --no-graph ${limitArg}`,
    { cwd, encoding: 'utf-8' }
  );
  return parseJjLog(output);
}
```

## Commits and Descriptions

### Describe (Set Message on Working Copy)
```bash
jj describe -m "My commit message"
```

### Commit (Finalize and Create New Working Copy)
```bash
jj commit -m "Commit message"
```

**Difference:**
- `describe`: Updates the current working copy's description
- `commit`: Finalizes current working copy and creates a new empty one on top

```typescript
function describe(cwd: string, message: string): void {
  execSync(`jj describe -m "${escapeMessage(message)}"`, { cwd, stdio: 'pipe' });
}

function commit(cwd: string, message: string): void {
  execSync(`jj commit -m "${escapeMessage(message)}"`, { cwd, stdio: 'pipe' });
}

function escapeMessage(msg: string): string {
  return msg.replace(/"/g, '\\"').replace(/\$/g, '\\$');
}
```

## Diff

### Summary View
```bash
jj diff --summary
# Output:
# A test.txt
# M other.txt
# D deleted.txt
```

### Git-format Diff
```bash
jj diff --git
```

### Compare Specific Revisions
```bash
jj diff -r @              # Working copy vs parent
jj diff --from main --to @  # main to working copy
jj diff -r abc123         # Specific revision vs its parent
```

### Custom Template for Changed Files
```bash
jj diff -T 'path ++ " " ++ status ++ "\n"'
# Output:
# test.txt added
# other.txt modified
```

### TypeScript Helper
```typescript
interface DiffEntry {
  path: string;
  status: 'added' | 'modified' | 'removed' | 'copied' | 'renamed';
}

function getDiffSummary(cwd: string, revision = '@'): DiffEntry[] {
  const output = execSync(
    `jj diff -r ${revision} -T 'path ++ "\\t" ++ status ++ "\\n"'`,
    { cwd, encoding: 'utf-8' }
  );

  return output
    .trim()
    .split('\n')
    .filter(line => line.length > 0)
    .map(line => {
      const [path, status] = line.split('\t');
      return { path, status: status as DiffEntry['status'] };
    });
}
```

## Undo

```bash
jj undo
```

Restores the repo to the state before the last operation. Can be called repeatedly to go further back.

```typescript
function undo(cwd: string): void {
  execSync('jj undo', { cwd, stdio: 'pipe' });
}
```

### Operation Log
```bash
jj op log --no-graph
```

Shows history of all operations, useful for debugging.

## New (Create Branch)

```bash
# Create new commit from current working copy
jj new

# Create new commit from specific parent
jj new @-

# Create merge commit from multiple parents
jj new parent1 parent2 -m "Merge"
```

```typescript
function createNew(cwd: string, parents: string[] = ['@'], message?: string): void {
  const parentsArg = parents.join(' ');
  const msgArg = message ? `-m "${escapeMessage(message)}"` : '';
  execSync(`jj new ${parentsArg} ${msgArg}`, { cwd, stdio: 'pipe' });
}
```

## Conflicts

### Detection

Conflicts appear in:
1. `jj status` output with `(conflict)` marker
2. `jj log` with template `conflict` field
3. Warning messages listing conflicted paths

```bash
# Check if working copy has conflicts
jj log -r @ -T 'stringify(conflict)'
# Output: "true" or "false"
```

### List Conflicted Files
```bash
jj resolve --list
# Output:
# conflict.txt    2-sided conflict
```

### Conflict Markers in Files
```
<<<<<<< conflict 1 of 1
%%%%%%% diff from: uuwnmxsn 189d293a "Initial commit"
\\\\\\\        to: nzklznuq 8d75d752 "Branch A"
+Conflict A
+++++++ rvmkmklw 22d92485 "Branch B"
Conflict B
>>>>>>> conflict 1 of 1 ends
```

### TypeScript Conflict Detection
```typescript
function hasConflicts(cwd: string): boolean {
  const output = execSync(
    `jj log -r @ -T 'stringify(conflict)'`,
    { cwd, encoding: 'utf-8' }
  );
  return output.trim() === 'true';
}

function getConflictedFiles(cwd: string): string[] {
  try {
    const output = execSync('jj resolve --list', { cwd, encoding: 'utf-8' });
    return output
      .trim()
      .split('\n')
      .filter(line => line.length > 0)
      .map(line => line.split(/\s+/)[0]);
  } catch {
    return [];
  }
}
```

### Resolving Conflicts
```bash
# Use external merge tool
jj resolve

# Use specific tool
jj resolve --tool meld

# Accept one side
jj resolve --tool :ours     # Keep current side
jj resolve --tool :theirs   # Keep other side
```

## File Operations

```bash
# List files in a revision
jj file list
jj file list -r @-

# Show file contents
jj file show path/to/file
jj file show -r @- path/to/file
```

## Bookmarks (Branches)

```bash
# List bookmarks
jj bookmark list

# Create bookmark
jj bookmark create my-feature -r @

# Move bookmark
jj bookmark move my-feature -r @

# Delete bookmark
jj bookmark delete my-feature
```

## Git Interop

### Export to Git (Colocated)
In colocated repos, export happens automatically. For non-colocated:

```bash
jj git export
```

### Import from Git
```bash
jj git import
```

## Error Handling

### Exit Codes
- `0`: Success
- `1`: Error (invalid revision, no repo, etc.)

### Common Errors

```typescript
function runJj(cmd: string, cwd: string): { stdout: string; stderr: string } {
  try {
    const stdout = execSync(`jj ${cmd}`, { cwd, encoding: 'utf-8', stdio: 'pipe' });
    return { stdout, stderr: '' };
  } catch (error: any) {
    const stderr = error.stderr?.toString() || '';

    // Parse error type
    if (stderr.includes('There is no jj repo')) {
      throw new Error('NOT_A_JJ_REPO');
    }
    if (stderr.includes("doesn't exist")) {
      throw new Error('REVISION_NOT_FOUND');
    }
    if (stderr.includes('Failed to parse')) {
      throw new Error('PARSE_ERROR');
    }

    throw new Error(`JJ_ERROR: ${stderr}`);
  }
}
```

### Error Messages
```
Error: There is no jj repo in "."
Error: Revision `nonexistent` doesn't exist
Error: Failed to parse template: ...
```

## Template Reference

### Commit Fields (JSON-serializable)
```
commit_id      - Full commit SHA
change_id      - Stable change ID
parents        - Array of parent commit IDs
description    - Commit message
author         - { name, email, timestamp }
committer      - { name, email, timestamp }
```

### Commit Fields (Template only)
```
conflict       - Boolean, true if has conflicts
empty          - Boolean, true if no changes
divergent      - Boolean, true if change ID has multiple commits
hidden         - Boolean, true if abandoned
```

### Useful Templates
```bash
# JSON output
jj log -T 'json(self) ++ "\n"' --no-graph

# Custom fields
jj log -T 'change_id.short() ++ " " ++ description.first_line() ++ "\n"' --no-graph

# Conditional output
jj log -T 'if(conflict, "CONFLICT: ", "") ++ description.first_line() ++ "\n"' --no-graph
```

## Global Options

```bash
--repository, -R <path>    # Specify repo path
--color <when>             # always, never, auto
--quiet                    # Suppress non-essential output
--no-pager                 # Disable pager
--ignore-working-copy      # Don't snapshot working copy
```

## Recommended Wrapper

```typescript
import { spawn, execSync } from 'child_process';

interface JjOptions {
  cwd: string;
  quiet?: boolean;
  color?: 'never' | 'always' | 'auto';
}

class JjClient {
  constructor(private options: JjOptions) {}

  private exec(args: string[]): string {
    const fullArgs = [
      ...args,
      '--color', this.options.color || 'never',
      ...(this.options.quiet ? ['--quiet'] : []),
    ];

    return execSync(`jj ${fullArgs.join(' ')}`, {
      cwd: this.options.cwd,
      encoding: 'utf-8',
      stdio: 'pipe',
    });
  }

  isRepo(): boolean {
    try {
      this.exec(['root']);
      return true;
    } catch {
      return false;
    }
  }

  getLog(limit?: number): JjCommit[] {
    const args = ['log', '-T', "'json(self) ++ \"\\n\"'", '--no-graph'];
    if (limit) args.push('-n', String(limit));
    return parseJjLog(this.exec(args));
  }

  hasConflicts(): boolean {
    const output = this.exec(['log', '-r', '@', '-T', "'stringify(conflict)'"]);
    return output.trim() === 'true';
  }

  describe(message: string): void {
    this.exec(['describe', '-m', `"${escapeMessage(message)}"`]);
  }

  commit(message: string): void {
    this.exec(['commit', '-m', `"${escapeMessage(message)}"`]);
  }

  undo(): void {
    this.exec(['undo']);
  }

  getDiff(revision = '@'): DiffEntry[] {
    const output = this.exec(['diff', '-r', revision, '-T', "'path ++ \"\\t\" ++ status ++ \"\\n\"'"]);
    return parseDiffOutput(output);
  }
}
```

## Summary of Key Commands

| Operation | Command | JSON Support |
|-----------|---------|--------------|
| Detect repo | `jj root` | No |
| Initialize | `jj git init --colocate` | No |
| Status | `jj status` | No (parse text) |
| Log | `jj log -T 'json(self)'` | Yes |
| Describe | `jj describe -m "msg"` | No |
| Commit | `jj commit -m "msg"` | No |
| Diff | `jj diff --summary` | Partial |
| Undo | `jj undo` | No |
| Check conflicts | `jj log -r @ -T 'conflict'` | Yes (boolean) |
| List conflicts | `jj resolve --list` | No (parse text) |
| Colocation status | `jj git colocation status` | No (parse text) |
