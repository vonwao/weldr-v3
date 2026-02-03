import { FileWatcher } from "../watcher/FileWatcher.js";
import { JjClient } from "../jj/JjClient.js";
import type { WeldrConfig } from "../types/config.js";
import type { FileChange } from "../types/events.js";

export type DaemonLogger = Pick<Console, "log" | "error">;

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
  private running = false;
  private shuttingDown = false;
  private commitPending = false;
  private commitLoopPromise: Promise<void> | null = null;

  constructor(options: WeldrDaemonOptions) {
    this.projectRoot = options.projectRoot;
    this.jjClient = options.jjClient ?? new JjClient(this.projectRoot);
    this.logger = options.logger ?? console;
    this.watcher =
      options.watcher ??
      new FileWatcher(this.projectRoot, {
        debounceMs: options.config?.debounceMs,
        ignored: options.config?.ignorePatterns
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

    this.running = false;
  }

  private handleChanges(_changes: FileChange[]): void {
    if (this.shuttingDown) {
      return;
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
      await this.commitOnce();
    }
  }

  private async commitOnce(): Promise<void> {
    if (this.shuttingDown) {
      return;
    }

    try {
      const status = await this.jjClient.status();
      if (status === "conflicts") {
        this.logger.error(
          "Conflicts detected in jj working copy; skipping auto-commit."
        );
        return;
      }

      const diffs = await this.jjClient.diff();
      if (diffs.length === 0) {
        this.logger.log("No changes to commit.");
        return;
      }

      const message = buildCommitMessage(diffs.length);
      const result = await this.jjClient.commit(message);
      const commitLabel = result.commit.changeId || result.commit.commitId;

      this.logger.log(
        `Auto-committed ${diffs.length} file(s) as ${commitLabel}.`
      );
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : "Unknown error while creating auto-commit.";
      this.logger.error(message);
    }
  }
}
