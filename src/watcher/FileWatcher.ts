import chokidar, { FSWatcher, WatchOptions } from "chokidar";
import { FileChange, FileChangeType } from "../types/events.js";

export type FileWatcherCallback = (changes: FileChange[]) => void;

export interface FileWatcherOptions {
  debounceMs?: number;
  ignored?: Array<string | RegExp>;
  watcherFactory?: (path: string, options: WatchOptions) => FSWatcher;
}

const DEFAULT_IGNORED: Array<string | RegExp> = [
  "**/node_modules/**",
  "**/.git/**",
  "**/.jj/**",
  "**/dist/**"
];

export class FileWatcher {
  private readonly rootPath: string;
  private readonly debounceMs: number;
  private readonly ignored: Array<string | RegExp>;
  private readonly watcherFactory: (path: string, options: WatchOptions) => FSWatcher;
  private watcher?: FSWatcher;
  private timer?: NodeJS.Timeout;
  private pendingChanges: FileChange[] = [];
  private readonly callbacks = new Set<FileWatcherCallback>();

  constructor(rootPath: string, options: FileWatcherOptions = {}) {
    this.rootPath = rootPath;
    this.debounceMs = options.debounceMs ?? 5000;
    this.ignored = options.ignored ?? DEFAULT_IGNORED;
    this.watcherFactory =
      options.watcherFactory ?? ((path, opts) => chokidar.watch(path, opts));
  }

  onChanges(callback: FileWatcherCallback): void {
    this.callbacks.add(callback);
  }

  async start(): Promise<void> {
    if (this.watcher) {
      return;
    }

    this.watcher = this.watcherFactory(this.rootPath, {
      ignored: this.ignored,
      ignoreInitial: true,
      persistent: true
    });

    this.watcher.on("add", (path) => this.enqueueChange("add", path));
    this.watcher.on("change", (path) => this.enqueueChange("modify", path));
    this.watcher.on("unlink", (path) => this.enqueueChange("delete", path));
  }

  async stop(): Promise<void> {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = undefined;
    }
    this.pendingChanges = [];

    if (this.watcher) {
      const watcher = this.watcher;
      this.watcher = undefined;
      await watcher.close();
    }
  }

  private enqueueChange(type: FileChangeType, path: string): void {
    this.pendingChanges.push({ type, path, timestamp: Date.now() });

    if (this.timer) {
      clearTimeout(this.timer);
    }

    this.timer = setTimeout(() => {
      this.timer = undefined;
      this.flushChanges();
    }, this.debounceMs);
  }

  private flushChanges(): void {
    if (this.pendingChanges.length === 0) {
      return;
    }

    const batch = this.pendingChanges;
    this.pendingChanges = [];

    for (const callback of this.callbacks) {
      callback(batch);
    }
  }
}
