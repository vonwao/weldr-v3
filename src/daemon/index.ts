import { relative } from "node:path";
import { FileWatcher } from "../watcher/FileWatcher.js";
import { JjClient, JjCommandError } from "../jj/JjClient.js";
import { DaemonSyncIntegration } from "./sync-integration.js";
import type { WeldrConfig } from "../types/config.js";
import type { FileChange } from "../types/events.js";
import type { Commit } from "../jj/types.js";

export interface DaemonLogger {
  log: (message: string) => void;
  info: (message: string) => void;
  success: (message: string) => void;
  warn: (message: string) => void;
  error: (message: string) => void;
}

export interface WeldrDaemonOptions {
  projectRoot: string;
  config?: WeldrConfig;
  jjClient?: JjClient;
  watcher?: FileWatcher;
  logger?: DaemonLogger;
}

const buildCommitMessage = (fileCount: number): string => {
  if (fileCount <= 0) {
    return "Auto-commit";
  }

  return fileCount === 1
    ? "Auto-commit: 1 file change"
    : `Auto-commit: ${fileCount} file changes`;
};

export class WeldrDaemon {
  private readonly projectRoot: string;
  private readonly jjClient: JjClient;
  private readonly watcher: FileWatcher;
  private readonly logger: DaemonLogger;
  private readonly syncIntegration?: DaemonSyncIntegration;
  private running = false;
  private shuttingDown = false;
  private commitPending = false;
  private commitLoopPromise: Promise<void> | null = null;
  private ignoreWatcherEvents = false;
  private pendingChangesWhilePaused = false;

  constructor(options: WeldrDaemonOptions) {
    this.projectRoot = options.projectRoot;
    this.jjClient = options.jjClient ?? new JjClient(this.projectRoot);
    const defaultLogger: DaemonLogger = {
      log: (message) => console.log(message),
      info: (message) => console.log(message),
      success: (message) => console.log(message),
      warn: (message) => console.warn(message),
      error: (message) => console.error(message)
    };
    this.logger = options.logger ?? defaultLogger;
    this.watcher =
      options.watcher ??
      new FileWatcher(this.projectRoot, {
        debounceMs: options.config?.debounceMs,
        ignored: options.config?.ignorePatterns
      });

    this.syncIntegration = new DaemonSyncIntegration({
      projectRoot: this.projectRoot,
      config: options.config,
      jjClient: this.jjClient,
      logger: this.logger,
      runWithChangeHandlingPaused: this.runWithChangeHandlingPaused.bind(this)
    });
  }

  async start(): Promise<void> {
    if (this.running) {
      return;
    }

    const isRepo = await this.jjClient.isJjRepo();
    if (!isRepo) {
      throw new Error(`jj repository not found at ${this.projectRoot}`);
    }

    await this.syncIntegration?.start();

    this.watcher.onChanges((changes) => this.handleChanges(changes));
    await this.watcher.start();
    this.running = true;
  }

  async stop(): Promise<void> {
    if (!this.running) {
      return;
    }

    this.shuttingDown = true;
    this.commitPending = false;

    await this.watcher.stop();

    if (this.commitLoopPromise) {
      await this.commitLoopPromise;
    }

    await this.syncIntegration?.stop();
    this.running = false;
  }

  private handleChanges(changes: FileChange[]): void {
    if (this.shuttingDown) {
      return;
    }

    if (this.ignoreWatcherEvents) {
      this.pendingChangesWhilePaused = true;
      return;
    }

    for (const change of changes) {
      const displayPath = this.formatChangePath(change.path);
      this.logger.info(`● Change detected: ${displayPath}`);
    }

    this.commitPending = true;

    if (!this.commitLoopPromise) {
      this.commitLoopPromise = this.runCommitLoop().finally(() => {
        this.commitLoopPromise = null;
      });
    }
  }

  private async runCommitLoop(): Promise<void> {
    while (this.commitPending && !this.shuttingDown) {
      this.commitPending = false;
      const commit = await this.commitOnce();
      if (commit) {
        await this.syncIntegration?.handleLocalCommit(commit);
      }
    }
  }

  private async commitOnce(): Promise<Commit | null> {
    if (this.shuttingDown) {
      return null;
    }

    try {
      const status = await this.jjClient.status();
      if (status === "conflicts") {
        this.logger.error(
          "Conflicts detected in jj working copy; skipping auto-commit."
        );
        return null;
      }

      const diffs = await this.jjClient.diff();
      if (diffs.length === 0) {
        this.logger.info("No changes to commit.");
        return null;
      }

      const message = buildCommitMessage(diffs.length);
      const result = await this.jjClient.commit(message);
      const commitLabel = result.commit.changeId || result.commit.commitId;

      const changeLabel =
        diffs.length === 1 ? "1 file changed" : `${diffs.length} files changed`;
      this.logger.success(`Committed: "${changeLabel}" (${commitLabel})`);
      return result.commit;
    } catch (error) {
      if (error instanceof JjCommandError) {
        this.logger.error("jj command failed");
        const details =
          error.result.stderr.trim() || error.result.stdout.trim();
        if (details.length > 0) {
          for (const line of details.split(/\r?\n/)) {
            if (line.length > 0) {
              this.logger.error(`  ${line}`);
            }
          }
        }
      } else {
        const message =
          error instanceof Error
            ? error.message
            : "Unknown error while creating auto-commit.";
        this.logger.error(message);
      }
    }

    return null;
  }

  private formatChangePath(path: string): string {
    const relativePath = relative(this.projectRoot, path);
    if (!relativePath || relativePath.startsWith("..")) {
      return path;
    }
    return relativePath;
  }

  private async runWithChangeHandlingPaused<T>(
    fn: () => Promise<T>
  ): Promise<T> {
    this.ignoreWatcherEvents = true;

    if (this.commitLoopPromise) {
      await this.commitLoopPromise;
    }

    try {
      return await fn();
    } finally {
      this.ignoreWatcherEvents = false;
      if (this.pendingChangesWhilePaused && !this.shuttingDown) {
        this.pendingChangesWhilePaused = false;
        this.commitPending = true;
        if (!this.commitLoopPromise) {
          this.commitLoopPromise = this.runCommitLoop().finally(() => {
            this.commitLoopPromise = null;
          });
        }
      }
    }
  }
}
