# weldr init

Initialize weldr in a project directory.

## Usage

```bash
weldr init [options]
```

## What It Does

1. Creates `.weldr/` directory with `config.json`
2. Initializes Jujutsu (jj) repository
3. Enables git colocation (if .git exists)

## Options

| Option | Description |
|--------|-------------|
| `--help` | Show help |

## Examples

```bash
# Initialize in current directory
cd my-project
weldr init

# Output:
# - Initializing WELDR...
# ✓ Initialization complete.
# Initialized JJ repo in /path/to/my-project.
# Colocation: enabled.
# Created config at /path/to/my-project/.weldr/config.json.
```

## Config File

After init, `.weldr/config.json` contains:

```json
{
  "version": 1,
  "project": {
    "name": "my-project"
  }
}
```

## Notes

- Safe to run in existing git repos
- jj stores its data in `.jj/` directory
- Both `.weldr/` and `.jj/` should be gitignored
