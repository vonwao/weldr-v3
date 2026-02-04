import Database from "better-sqlite3";
import { resolve } from "node:path";
import type { SyncChange } from "../sync/types.js";
import { MIGRATIONS } from "./schema.js";

type SqliteDatabase = InstanceType<typeof Database>;

export interface ProjectRow {
  id: string;
  name: string | null;
  created_at: number | null;
  head_change_id: string | null;
}

export interface ChangeRow {
  id: string;
  project_id: string;
  change_id: string;
  parent_ids: string | null;
  message: string | null;
  author: string | null;
  timestamp: number | null;
  data: string | null;
}

export interface ClientRow {
  id: string;
  project_id: string | null;
  user_id: string | null;
  last_seen: number | null;
}

export interface ServerDatabaseOptions {
  path?: string;
}

export const DEFAULT_DB_PATH = "./weldr-server.db";

export function resolveDbPath(dbPath?: string): string {
  if (!dbPath || dbPath.trim() === "") {
    return resolve(DEFAULT_DB_PATH);
  }

  if (dbPath === ":memory:") {
    return dbPath;
  }

  return resolve(dbPath);
}

export class ServerDatabase {
  private db: SqliteDatabase;

  constructor(options: ServerDatabaseOptions = {}) {
    const filePath = resolveDbPath(options.path);
    this.db = new Database(filePath);
    this.db.pragma("journal_mode = WAL");
    this.db.pragma("foreign_keys = ON");
  }

  migrate(): void {
    this.db.exec(
      "CREATE TABLE IF NOT EXISTS _migrations (id TEXT PRIMARY KEY, applied_at INTEGER NOT NULL)"
    );

    const appliedRows = this.db
      .prepare("SELECT id FROM _migrations")
      .all() as Array<{ id: string }>;
    const applied = new Set<string>(appliedRows.map((row) => row.id));

    const insertMigration = this.db.prepare(
      "INSERT INTO _migrations (id, applied_at) VALUES (?, ?)"
    );

    const apply = this.db.transaction(() => {
      for (const migration of MIGRATIONS) {
        if (applied.has(migration.id)) {
          continue;
        }
        this.db.exec(migration.sql);
        insertMigration.run(migration.id, Date.now());
      }
    });

    apply();
  }

  close(): void {
    this.db.close();
  }

  listProjects(): ProjectRow[] {
    return this.db
      .prepare("SELECT id, name, created_at, head_change_id FROM projects")
      .all() as ProjectRow[];
  }

  listChanges(projectId: string): ChangeRow[] {
    return this.db
      .prepare(
        "SELECT id, project_id, change_id, parent_ids, message, author, timestamp, data FROM changes WHERE project_id = ? ORDER BY timestamp ASC"
      )
      .all(projectId) as ChangeRow[];
  }

  listChangesSince(projectId: string, since: number): ChangeRow[] {
    return this.db
      .prepare(
        "SELECT id, project_id, change_id, parent_ids, message, author, timestamp, data FROM changes WHERE project_id = ? AND timestamp > ? ORDER BY timestamp ASC"
      )
      .all(projectId, since) as ChangeRow[];
  }

  ensureProject(projectId: string, name: string | null = null): void {
    const createdAt = Date.now();
    this.db
      .prepare(
        "INSERT INTO projects (id, name, created_at, head_change_id) VALUES (?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET name = COALESCE(excluded.name, projects.name)"
      )
      .run(projectId, name, createdAt, null);
  }

  updateProjectHead(projectId: string, headChangeId: string | null): void {
    this.db
      .prepare("UPDATE projects SET head_change_id = ? WHERE id = ?")
      .run(headChangeId, projectId);
  }

  recordChange(projectId: string, change: SyncChange, timestamp = Date.now()): void {
    this.ensureProject(projectId);

    const insert = this.db.prepare(
      "INSERT OR IGNORE INTO changes (id, project_id, change_id, parent_ids, message, author, timestamp, data) VALUES (?, ?, ?, ?, ?, ?, ?, ?)"
    );

    insert.run(
      change.change_id,
      projectId,
      change.change_id,
      JSON.stringify(change.parent_ids ?? []),
      change.description,
      change.author,
      timestamp,
      JSON.stringify(change)
    );

    this.updateProjectHead(projectId, change.change_id);
  }

  upsertClient(
    clientId: string,
    userId: string,
    projectId: string | null,
    lastSeen = Date.now()
  ): void {
    this.db
      .prepare(
        "INSERT INTO clients (id, project_id, user_id, last_seen) VALUES (?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET project_id = excluded.project_id, user_id = excluded.user_id, last_seen = excluded.last_seen"
      )
      .run(clientId, projectId, userId, lastSeen);
  }

  updateClientLastSeen(clientId: string, lastSeen = Date.now()): void {
    this.db
      .prepare("UPDATE clients SET last_seen = ? WHERE id = ?")
      .run(lastSeen, clientId);
  }

  getClientLastSeen(clientId: string): number | null {
    const row = this.db
      .prepare("SELECT last_seen FROM clients WHERE id = ?")
      .get(clientId) as { last_seen: number | null } | undefined;
    return row?.last_seen ?? null;
  }
}
