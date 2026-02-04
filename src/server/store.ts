import type { SyncChange } from "../sync/types.js";
import type WebSocket from "ws";
import type { ServerDatabase } from "./db.js";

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

    for (const projectId of client.subscriptions) {
      const project = this.projects.get(projectId);
      if (project) {
        project.subscribers.delete(clientId);
      }
    }

    this.socketToClientId.delete(client.socket);
    this.clients.delete(clientId);
    this.db?.updateClientLastSeen(clientId);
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
    this.db?.upsertClient(clientId, client.userId, projectId);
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
    this.db?.updateClientLastSeen(clientId);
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

      const changeRows = this.db.listChanges(project.id);
      for (const row of changeRows) {
        if (!row.data) {
          continue;
        }

        try {
          const parsed = JSON.parse(row.data) as SyncChange;
          projectState.changes.push(parsed);
        } catch {
          continue;
        }
      }

      if (!projectState.headChangeId && projectState.changes.length > 0) {
        projectState.headChangeId =
          projectState.changes[projectState.changes.length - 1].change_id;
      }

      this.projects.set(project.id, projectState);
    }
  }
}
