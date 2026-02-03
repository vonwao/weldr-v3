import { EventEmitter } from "node:events";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FileWatcher } from "./FileWatcher.js";
import type { FSWatcher } from "chokidar";
import type { FileChange } from "../types/events.js";

class FakeWatcher extends EventEmitter {
  close = vi.fn(async () => undefined);
}

describe("FileWatcher", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("passes ignored patterns and options to chokidar", async () => {
    const fakeWatcher = new FakeWatcher();
    let receivedOptions: Record<string, unknown> | undefined;

    const watcher = new FileWatcher("/tmp/project", {
      watcherFactory: (_path, options) => {
        receivedOptions = options as Record<string, unknown>;
        return fakeWatcher as unknown as FSWatcher;
      }
    });

    await watcher.start();

    expect(receivedOptions?.ignored).toEqual([
      "**/node_modules/**",
      "**/.git/**",
      "**/.jj/**",
      "**/dist/**"
    ]);
    expect(receivedOptions?.ignoreInitial).toBe(true);
    expect(receivedOptions?.persistent).toBe(true);
  });

  it("batches add/change/delete events within the debounce window", async () => {
    vi.useFakeTimers();

    const fakeWatcher = new FakeWatcher();
    const watcher = new FileWatcher("/tmp/project", {
      watcherFactory: () => fakeWatcher as unknown as FSWatcher
    });

    const batches: FileChange[][] = [];
    watcher.onChanges((changes) => batches.push(changes));

    await watcher.start();

    fakeWatcher.emit("add", "/tmp/project/a.txt");
    fakeWatcher.emit("change", "/tmp/project/a.txt");
    fakeWatcher.emit("unlink", "/tmp/project/a.txt");

    expect(batches).toHaveLength(0);

    vi.advanceTimersByTime(5000);

    expect(batches).toHaveLength(1);
    expect(batches[0].map((change) => change.type)).toEqual([
      "add",
      "modify",
      "delete"
    ]);
  });

  it("uses custom debounce durations", async () => {
    vi.useFakeTimers();

    const fakeWatcher = new FakeWatcher();
    const watcher = new FileWatcher("/tmp/project", {
      debounceMs: 250,
      watcherFactory: () => fakeWatcher as unknown as FSWatcher
    });

    const batches: FileChange[][] = [];
    watcher.onChanges((changes) => batches.push(changes));

    await watcher.start();

    fakeWatcher.emit("add", "/tmp/project/b.txt");

    vi.advanceTimersByTime(249);
    expect(batches).toHaveLength(0);

    vi.advanceTimersByTime(1);
    expect(batches).toHaveLength(1);
  });
});
