import type { SyncChange } from "../sync/types.js";
import type WebSocket from "ws";
import type { ChangeRow, ServerDatabase } from "./db.js";

export interface ConnectedClient {
  id: string;
  socket: WebSocket;
  userId: string;
  sessionId: string;
  subscriptions: Set<string>;
  connectedAt: Date;
}

export interface ProjectState {
  projectId: string;
  changes: SyncChange[];
  headChangeId: string | null;
  subscribers: Set<string>;
}

export interface StoreOptions {
  db?: ServerDatabase;
}

export class Store {
  private clients: Map<string, ConnectedClient> = new Map();
  private projects: Map<string, ProjectState> = new Map();
  private socketToClientId: Map<WebSocket, string> = new Map();
  private db?: ServerDatabase;

  constructor(options: StoreOptions = {}) {
    this.db = options.db;
    if (this.db) {
      this.hydrateFromDatabase();
    }
  }

  attachDatabase(db: ServerDatabase): void {
    if (this.db) {
      return;
    }
    this.db = db;
    this.hydrateFromDatabase();
  }

  addClient(client: ConnectedClient): void {
    this.clients.set(client.id, client);
    this.socketToClientId.set(client.socket, client.id);
    this.db?.upsertClient(client.id, client.userId, null, client.connectedAt.getTime());
  }

  removeClient(clientId: string): void {
    const client = this.clients.get(clientId);
    if (!client) return;

    this.touchClient(clientId);

    for (const projectId of client.subscriptions) {
      const project = this.projects.get(projectId);
      if (project) {
        project.subscribers.delete(clientId);
      }
    }

    this.socketToClientId.delete(client.socket);
    this.clients.delete(clientId);
  }

  getClient(clientId: string): ConnectedClient | undefined {
    return this.clients.get(clientId);
  }

  getClientBySocket(socket: WebSocket): ConnectedClient | undefined {
    const clientId = this.socketToClientId.get(socket);
    return clientId ? this.clients.get(clientId) : undefined;
  }

  getAllClients(): ConnectedClient[] {
    return Array.from(this.clients.values());
  }

  getOrCreateProject(projectId: string): ProjectState {
    let project = this.projects.get(projectId);
    if (!project) {
      project = {
        projectId,
        changes: [],
        headChangeId: null,
        subscribers: new Set(),
      };
      this.projects.set(projectId, project);
      this.db?.ensureProject(projectId);
    }
    return project;
  }

  getProject(projectId: string): ProjectState | undefined {
    return this.projects.get(projectId);
  }

  subscribeToProject(clientId: string, projectId: string): void {
    const client = this.clients.get(clientId);
    if (!client) return;

    const project = this.getOrCreateProject(projectId);
    project.subscribers.add(clientId);
    client.subscriptions.add(projectId);
    // Don't update lastSeen here - we want to preserve the lastSeen from when the client was last active
    // Only record the subscription relationship
    this.db?.upsertClient(clientId, client.userId, projectId);
    // For the userId::projectId key, preserve existing lastSeen if it exists
    const existingLastSeen = this.db?.getClientLastSeen(this.projectClientKey(client.userId, projectId));
    if (existingLastSeen === null) {
      // First time subscribing - set lastSeen to now
      this.db?.upsertClient(this.projectClientKey(client.userId, projectId), client.userId, projectId);
    }
    // If existingLastSeen exists, don't update it - we need to replay changes since that time
  }

  unsubscribeFromProject(clientId: string, projectId: string): void {
    const client = this.clients.get(clientId);
    if (client) {
      client.subscriptions.delete(projectId);
    }

    const project = this.projects.get(projectId);
    if (project) {
      project.subscribers.delete(clientId);
    }
  }

  addChange(projectId: string, change: SyncChange): void {
    const project = this.getOrCreateProject(projectId);
    project.changes.push(change);
    project.headChangeId = change.change_id;
    this.db?.recordChange(projectId, change);
  }

  getProjectSubscribers(projectId: string): ConnectedClient[] {
    const project = this.projects.get(projectId);
    if (!project) return [];

    return Array.from(project.subscribers)
      .map((clientId) => this.clients.get(clientId))
      .filter((client): client is ConnectedClient => client !== undefined);
  }

  getProjectChanges(projectId: string): SyncChange[] {
    return this.projects.get(projectId)?.changes ?? [];
  }

  clear(): void {
    this.clients.clear();
    this.projects.clear();
    this.socketToClientId.clear();
  }

  getStats(): { clientCount: number; projectCount: number; totalChanges: number } {
    let totalChanges = 0;
    for (const project of this.projects.values()) {
      totalChanges += project.changes.length;
    }
    return {
      clientCount: this.clients.size,
      projectCount: this.projects.size,
      totalChanges,
    };
  }

  touchClient(clientId: string): void {
    if (!this.db) {
      return;
    }

    const client = this.clients.get(clientId);
    if (!client) {
      return;
    }

    const lastSeen = Date.now();
    this.db.updateClientLastSeen(clientId, lastSeen);

    for (const projectId of client.subscriptions) {
      this.db.upsertClient(
        this.projectClientKey(client.userId, projectId),
        client.userId,
        projectId,
        lastSeen
      );
    }
  }

  loadProjectFromDatabase(projectId: string): void {
    if (!this.db) return;

    const project = this.getOrCreateProject(projectId);
    const changeRows = this.db.listChanges(projectId);
    const parsedChanges = this.parseChangeRows(changeRows);

    project.changes = parsedChanges;
    project.headChangeId =
      parsedChanges.length > 0 ? parsedChanges[parsedChanges.length - 1].change_id : null;
  }

  getProjectChangesSince(projectId: string, since: number): SyncChange[] {
    if (!this.db) return [];

    const changeRows = this.db.listChangesSince(projectId, since);
    return this.parseChangeRows(changeRows);
  }

  getLastSeenForProject(userId: string, projectId: string): number | null {
    if (!this.db) return null;

    return this.db.getClientLastSeen(this.projectClientKey(userId, projectId));
  }

  private hydrateFromDatabase(): void {
    if (!this.db) return;

    const projects = this.db.listProjects();
    for (const project of projects) {
      const projectState: ProjectState = {
        projectId: project.id,
        changes: [],
        headChangeId: project.head_change_id ?? null,
        subscribers: new Set(),
      };

      const parsedChanges = this.parseChangeRows(this.db.listChanges(project.id));
      projectState.changes = parsedChanges;

      if (!projectState.headChangeId && parsedChanges.length > 0) {
        projectState.headChangeId = parsedChanges[parsedChanges.length - 1].change_id;
      }

      this.projects.set(project.id, projectState);
    }
  }

  private projectClientKey(userId: string, projectId: string): string {
    return `${userId}::${projectId}`;
  }

  private parseChangeRows(changeRows: ChangeRow[]): SyncChange[] {
    const changes: SyncChange[] = [];

    for (const row of changeRows) {
      if (!row.data) {
        continue;
      }

      try {
        const parsed = JSON.parse(row.data) as SyncChange;
        changes.push(parsed);
      } catch {
        continue;
      }
    }

    return changes;
  }
}
