# Installation

## Prerequisites

- **Node.js 18+** — [Download](https://nodejs.org/)
- **Git** — weldr uses git for the underlying repository

## Install weldr

```bash
npm install -g weldr
```

Or with a specific version:

```bash
npm install -g weldr@0.1.0
```

## Verify Installation

```bash
weldr --version
# weldr 0.1.0

weldr --help
# Usage: weldr <command> [options]
# Commands: init, daemon, server, status
```

## Optional: Run a Sync Server

If you want to sync across machines, you'll need a server:

```bash
# Start a local server (for testing)
weldr server --port 9876 --auth-keys "your-secret-key"

# The server stores data in ./weldr-server.db (SQLite)
```

For production, see [Deployment Guide](../configuration/deployment.md).

## Next Steps

- [Quickstart Guide](quickstart.md) — get syncing in 5 minutes
