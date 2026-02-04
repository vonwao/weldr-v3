import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { createHash, randomUUID } from "node:crypto";
import { homedir, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { JjClient } from "../jj/JjClient.js";
import type { Commit } from "../jj/types.js";
import { SyncClient } from "../sync/SyncClient.js";
import type {
  ConnectionState,
  SyncChange,
  SyncClientIncomingMessage,
  SyncRequest,
  SyncResponse,
  SyncPush
} from "../sync/types.js";
import type { WeldrConfig } from "../types/config.js";
import type { SyncStatus } from "../types/events.js";

export type SyncIntegrationLogger = Pick<Console, "log" | "warn" | "error">;

type WithPausedChanges = <T>(fn: () => Promise<T>) => Promise<T>;

interface WeldrState {
  projectId?: string;
  deviceId?: string;
  sync?: {
    status?: SyncStatus;
    lastSyncTime?: string;
    lastSyncId?: string;
  };
}

interface QueuedChange {
  id: string;
  ts: string;
  change: SyncChange;
  attempts: number;
  lastError?: string;
}

export interface SyncIntegrationOptions {
  projectRoot: string;
  config?: WeldrConfig;
  jjClient: JjClient;
  syncClient?: SyncClient;
  logger?: SyncIntegrationLogger;
  now?: () => Date;
  idFactory?: () => string;
  statePath?: string;
  queueDir?: string;
  runWithChangeHandlingPaused?: WithPausedChanges;
}

const DEFAULT_SYNC_STATUS: SyncStatus = "disconnected";

const deriveProjectId = (projectRoot: string): string => {
  return createHash("sha256").update(projectRoot).digest("hex");
};

export class DaemonSyncIntegration {
  private readonly projectRoot: string;
  private readonly jjClient: JjClient;
  private readonly syncClient: SyncClient;
  private readonly logger: SyncIntegrationLogger;
  private readonly now: () => Date;
  private readonly idFactory: () => string;
  private readonly statePath: string;
  private readonly queueDir: string;
  private readonly runWithChangeHandlingPaused: WithPausedChanges;

  private readonly syncUrl?: string;
  private readonly syncToken?: string;
  private readonly configProjectId?: string;
  private readonly configDeviceId?: string;

  private enabled = false;
  private started = false;
  private connectionState: ConnectionState = "disconnected";
  private state: WeldrState = { sync: { status: DEFAULT_SYNC_STATUS } };
  private projectId = "";
  private deviceId = "";
  private lastSyncId = "";
  private queuePath = "";
  private queue: QueuedChange[] = [];
  private queueWritePromise: Promise<void> = Promise.resolve();
  private flushing = false;

  constructor(options: SyncIntegrationOptions) {
    this.projectRoot = options.projectRoot;
    this.jjClient = options.jjClient;
    this.logger = options.logger ?? console;
    this.syncClient =
      options.syncClient ?? new SyncClient({ logger: this.logger });
    this.now = options.now ?? (() => new Date());
    this.idFactory = options.idFactory ?? randomUUID;
    this.statePath =
      options.statePath ?? join(this.projectRoot, ".weldr", "state.json");
    this.queueDir =
      options.queueDir ?? join(homedir(), ".weldr", "offline-queue");
    this.runWithChangeHandlingPaused =
      options.runWithChangeHandlingPaused ??
      (async <T>(fn: () => Promise<T>) => await fn());

    this.syncUrl = options.config?.sync?.url;
    this.syncToken = options.config?.sync?.token;
    this.configProjectId = options.config?.sync?.projectId;
    this.configDeviceId = options.config?.sync?.deviceId;
    this.enabled = Boolean(this.syncUrl && this.syncToken);
    
    // Debug logging
    this.logger.log(`[sync] url=${this.syncUrl ?? "none"}, token=${this.syncToken ? "set" : "none"}, enabled=${this.enabled}`);
  }

  async start(): Promise<void> {
    this.logger.log(`[sync] start() called, enabled=${this.enabled}, started=${this.started}`);
    if (!this.enabled || this.started) {
      this.logger.log(`[sync] start() early return`);
      return;
    }

    this.started = true;
    this.logger.log(`[sync] connecting to ${this.syncUrl}`);
    await this.loadState();
    await this.loadQueue();

    this.syncClient.on("status", (state) => this.handleStatus(state));
    this.syncClient.onReceive((message) => {
      void this.handleIncoming(message);
    });

    this.logger.log(`[sync] calling syncClient.connect()`);
    this.syncClient.connect(this.syncUrl!, this.syncToken!);
  }

  async stop(): Promise<void> {
    if (!this.started) {
      return;
    }

    this.started = false;
    this.syncClient.disconnect();
    await this.persistQueue();
  }

  async handleLocalCommit(commit: Commit): Promise<void> {
    if (!this.enabled) {
      return;
    }

    if (!this.started) {
      await this.start();
    }

    try {
      const change = await this.buildSyncChange(commit);
      await this.enqueueChange(change);
      await this.flushQueue();
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : "Unknown error while preparing sync change.";
      this.logger.error(message);
    }
  }

  private async handleIncoming(message: SyncClientIncomingMessage): Promise<void> {
    switch (message.type) {
      case "sync_response":
        await this.handleSyncResponse(message);
        return;
      case "sync_push":
        await this.handleSyncPush(message);
        return;
      case "auth_error":
        this.logger.error(
          `Sync authentication error: ${message.code}`
        );
        return;
      case "error":
        this.logger.error(
          `Sync error: ${message.code} ${message.message ?? ""}`.trim()
        );
        return;
      case "conflict_notify":
        this.logger.warn(
          `Conflict detected in ${message.conflict.file_path} (status: ${message.conflict.status}).`
        );
        this.syncClient.send({ type: "ack", message_id: message.id });
        return;
      case "auth_ok":
      case "presence_update":
      case "pong":
        return;
      default: {
        const exhaustive: never = message;
        void exhaustive;
      }
    }
  }

  private handleStatus(state: ConnectionState): void {
    this.logger.log(`[sync] connection state changed: ${state}`);
    this.connectionState = state;

    if (state === "connected") {
      void this.updateSyncStatus(
        this.queue.length > 0 ? "syncing" : "connected"
      );
      this.syncClient.send({ type: "subscribe", project_id: this.projectId });
      void this.flushQueue();
      return;
    }

    void this.updateSyncStatus("disconnected");
  }

  private async handleSyncResponse(message: SyncResponse): Promise<void> {
    const entryIndex = this.queue.findIndex(
      (entry) => entry.id === message.request_id
    );

    if (entryIndex === -1) {
      this.logger.warn(
        `Sync response for unknown request ${message.request_id}.`
      );
    }

    if (message.status === "accepted" || message.status === "merged") {
      if (entryIndex !== -1) {
        this.queue.splice(entryIndex, 1);
        await this.persistQueue();
      }

      this.lastSyncId = message.request_id;
      await this.updateState({
        sync: {
          lastSyncId: this.lastSyncId,
          lastSyncTime: this.now().toISOString()
        }
      });

      if (this.connectionState === "connected") {
        await this.updateSyncStatus(
          this.queue.length > 0 ? "syncing" : "connected"
        );
      }

      return;
    }

    if (entryIndex !== -1) {
      const entry = this.queue[entryIndex];
      const detail =
        message.status === "conflict"
          ? "conflict"
          : message.rejection?.code ?? "rejected";
      entry.lastError = detail;
      await this.persistQueue();
    }
  }

  private async handleSyncPush(message: SyncPush): Promise<void> {
    this.syncClient.send({ type: "ack", message_id: message.id });

    await this.updateState({
      sync: { lastSyncTime: this.now().toISOString() }
    });

    await this.applyRemoteChange(message);
  }

  private async applyRemoteChange(message: SyncPush): Promise<void> {
    await this.runWithChangeHandlingPaused(async () => {
      const patch = this.decodeBundle(message.change.bundle);
      if (!patch) {
        this.logger.warn("Received empty sync bundle; skipping apply.");
        return;
      }

      const patchPath = await this.writeTempPatch(patch);

      try {
        const applyResult = await this.jjClient.exec(
          [
            "util",
            "exec",
            "--",
            "git",
            "apply",
            "--whitespace=nowarn",
            patchPath
          ],
          { allowFailure: true }
        );

        if (applyResult.exitCode !== 0) {
          const errorOutput = applyResult.stderr || applyResult.stdout;
          this.logger.error(
            `Failed to apply sync patch: ${errorOutput || "unknown error"}`
          );
          return;
        }

        const description =
          message.change.description?.trim() || "Sync: remote change";
        await this.jjClient.commit(description);
        this.logger.log(
          `Applied remote change ${message.change.change_id} from cloud.`
        );
      } finally {
        await this.safeRemove(patchPath);
      }
    });
  }

  private async buildSyncChange(commit: Commit): Promise<SyncChange> {
    const changeId = commit.changeId || commit.commitId;
    const bundle = await this.createBundle(changeId);
    return {
      change_id: changeId,
      parent_ids: commit.parents,
      description: commit.description || "Auto-commit",
      author: this.formatAuthor(commit),
      bundle,
      bundle_format: "jj-v1"
    };
  }

  private formatAuthor(commit: Commit): string {
    if (commit.author.email) {
      return commit.author.email;
    }

    if (commit.author.name) {
      return commit.author.name;
    }

    if (commit.committer.email) {
      return commit.committer.email;
    }

    return commit.committer.name || "unknown";
  }

  private async createBundle(changeId: string): Promise<string> {
    const result = await this.jjClient.exec([
      "diff",
      "--git",
      "-r",
      changeId
    ]);

    const payload = result.stdout ?? "";
    return Buffer.from(payload, "utf8").toString("base64");
  }

  private decodeBundle(bundle: string): string {
    if (!bundle) {
      return "";
    }

    return Buffer.from(bundle, "base64").toString("utf8");
  }

  private async enqueueChange(change: SyncChange): Promise<void> {
    const entry: QueuedChange = {
      id: this.idFactory(),
      ts: this.now().toISOString(),
      change,
      attempts: 0
    };

    this.queue.push(entry);
    await this.persistQueue();
  }

  private async flushQueue(): Promise<void> {
    if (this.flushing || this.connectionState !== "connected") {
      return;
    }

    if (this.queue.length === 0) {
      await this.updateSyncStatus("connected");
      return;
    }

    this.flushing = true;
    await this.updateSyncStatus("syncing");

    try {
      let position = 1;
      for (const entry of this.queue) {
        const request: SyncRequest = {
          type: "sync_request",
          project_id: this.projectId,
          change: entry.change,
          client_state: {
            head_change_id: entry.change.change_id,
            last_sync_id: this.lastSyncId
          },
          device_id: this.deviceId,
          offline_queue_position: position,
          id: entry.id,
          ts: entry.ts
        };

        this.syncClient.send(request);
        entry.attempts += 1;
        position += 1;
      }

      await this.persistQueue();
    } finally {
      this.flushing = false;
    }
  }

  private async loadState(): Promise<void> {
    const state = await this.readState();

    this.projectId =
      this.configProjectId ?? state.projectId ?? deriveProjectId(this.projectRoot);
    this.deviceId =
      this.configDeviceId ?? state.deviceId ?? this.idFactory();
    this.lastSyncId = state.sync?.lastSyncId ?? "";
    this.queuePath = join(this.queueDir, `${this.projectId}.json`);

    const nextState: WeldrState = {
      ...state,
      projectId: this.projectId,
      deviceId: this.deviceId,
      sync: {
        status: state.sync?.status ?? DEFAULT_SYNC_STATUS,
        lastSyncTime: state.sync?.lastSyncTime,
        lastSyncId: this.lastSyncId
      }
    };

    await this.writeState(nextState);
    this.state = nextState;
  }

  private async loadQueue(): Promise<void> {
    try {
      const raw = await readFile(this.queuePath, "utf8");
      const parsed = JSON.parse(raw) as QueuedChange[];
      this.queue = Array.isArray(parsed) ? parsed : [];
    } catch {
      this.queue = [];
    }
  }

  private async persistQueue(): Promise<void> {
    const payload = JSON.stringify(this.queue, null, 2);
    await this.ensureDir(dirname(this.queuePath));
    this.queueWritePromise = this.queueWritePromise.then(() =>
      writeFile(this.queuePath, `${payload}\n`, "utf8")
    );
    await this.queueWritePromise;
  }

  private async updateSyncStatus(status: SyncStatus): Promise<void> {
    if (this.state.sync?.status === status) {
      return;
    }

    await this.updateState({ sync: { status } });
  }

  private async updateState(patch: WeldrState): Promise<void> {
    const nextState: WeldrState = {
      ...this.state,
      ...patch,
      sync: {
        ...this.state.sync,
        ...patch.sync
      }
    };

    await this.writeState(nextState);
    this.state = nextState;
  }

  private async readState(): Promise<WeldrState> {
    try {
      const raw = await readFile(this.statePath, "utf8");
      return JSON.parse(raw) as WeldrState;
    } catch {
      return { sync: { status: DEFAULT_SYNC_STATUS } };
    }
  }

  private async writeState(state: WeldrState): Promise<void> {
    await this.ensureDir(dirname(this.statePath));
    const payload = JSON.stringify(state, null, 2);
    await writeFile(this.statePath, `${payload}\n`, "utf8");
  }

  private async ensureDir(path: string): Promise<void> {
    await mkdir(path, { recursive: true });
  }

  private async writeTempPatch(contents: string): Promise<string> {
    const filename = `weldr-sync-${this.idFactory()}.patch`;
    const path = join(tmpdir(), filename);
    await writeFile(path, contents, "utf8");
    return path;
  }

  private async safeRemove(path: string): Promise<void> {
    try {
      await rm(path, { force: true });
    } catch {
      return;
    }
  }
}
