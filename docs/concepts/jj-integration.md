# Jujutsu (jj) Integration

weldr uses [Jujutsu](https://github.com/martinvonz/jj) as its version control backend. Here's why and how.

## Why Jujutsu?

1. **Automatic commits** — jj tracks the working copy automatically
2. **Better merging** — handles more merge scenarios than git
3. **No staging area** — simpler mental model
4. **Git compatible** — can colocate with existing git repos

## How weldr Uses jj

### Initialization

`weldr init` runs:
```bash
jj git init --colocate  # If .git exists
# or
jj init                  # Fresh repo
```

### Change Detection

The daemon watches for file changes and:
1. Runs `jj st` to see what changed
2. Creates a new jj commit with the changes
3. Exports to git (if colocated)

### Sync Bundles

When syncing, weldr:
1. Generates a diff bundle from jj
2. Sends it to the server
3. Other clients apply the bundle with `jj import`

## Colocation Mode

When a `.git` directory exists, jj runs in **colocation mode**:
- jj and git share the same working copy
- jj commits are mirrored to git
- You can use git commands alongside jj

```
.git/           # Git repository
.jj/            # Jujutsu data
.weldr/         # weldr config
```

## Common jj Commands

| Command | Description |
|---------|-------------|
| `jj st` | Show status |
| `jj log` | Show commit history |
| `jj diff` | Show changes |
| `jj undo` | Undo last operation |
| `jj squash` | Combine commits |

## Learn More

- [Jujutsu Tutorial](https://martinvonz.github.io/jj/latest/tutorial/)
- [Jujutsu vs Git](https://martinvonz.github.io/jj/latest/git-comparison/)
