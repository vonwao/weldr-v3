import { mkdir, mkdtemp, rm, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { FileWatcher } from "./FileWatcher.js";
import type { FileChange } from "../types/events.js";

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe("FileWatcher integration", () => {
  let tempDir: string;
  let watcher: FileWatcher | undefined;

  beforeEach(async () => {
    tempDir = await mkdtemp(join(tmpdir(), "weldr-watcher-"));
  });

  afterEach(async () => {
    if (watcher) {
      await watcher.stop();
      watcher = undefined;
    }
    await rm(tempDir, { recursive: true, force: true });
  });

  const createBatchQueue = (fileWatcher: FileWatcher) => {
    const batches: FileChange[][] = [];
    const waiters: Array<(batch: FileChange[]) => void> = [];

    fileWatcher.onChanges((changes) => {
      const waiter = waiters.shift();
      if (waiter) {
        waiter(changes);
      } else {
        batches.push(changes);
      }
    });

    const nextBatch = (timeoutMs = 2000) =>
      new Promise<FileChange[]>((resolve, reject) => {
        if (batches.length > 0) {
          resolve(batches.shift() as FileChange[]);
          return;
        }

        const timer = setTimeout(() => {
          reject(new Error("Timed out waiting for changes"));
        }, timeoutMs);

        waiters.push((batch) => {
          clearTimeout(timer);
          resolve(batch);
        });
      });

    return { nextBatch, batches };
  };

  it("detects file add/change/delete events", async () => {
    watcher = new FileWatcher(tempDir, { debounceMs: 75 });
    const { nextBatch } = createBatchQueue(watcher);

    await watcher.start();
    await delay(100);

    const filePath = join(tempDir, "hello.txt");
    await writeFile(filePath, "first");
    const addBatch = await nextBatch();
    expect(addBatch.some((change) => change.type === "add" && change.path === filePath)).toBe(
      true
    );

    await writeFile(filePath, "second");
    const changeBatch = await nextBatch();
    expect(
      changeBatch.some((change) => change.type === "modify" && change.path === filePath)
    ).toBe(true);

    await unlink(filePath);
    const deleteBatch = await nextBatch();
    expect(
      deleteBatch.some((change) => change.type === "delete" && change.path === filePath)
    ).toBe(true);
  });

  it("debounces multiple rapid changes into a single batch", async () => {
    const fileOne = join(tempDir, "one.txt");
    const fileTwo = join(tempDir, "two.txt");
    await writeFile(fileOne, "init");
    await writeFile(fileTwo, "init");

    watcher = new FileWatcher(tempDir, { debounceMs: 200 });
    const { nextBatch, batches } = createBatchQueue(watcher);

    await watcher.start();
    await delay(100);

    await writeFile(fileOne, "a");
    await writeFile(fileTwo, "b");
    await writeFile(fileOne, "c");

    const batch = await nextBatch();
    expect(batches).toHaveLength(0);
    expect(batch.length).toBeGreaterThanOrEqual(2);
    await delay(250);
    expect(batches).toHaveLength(0);
  });

  it("ignores changes in ignored directories", async () => {
    watcher = new FileWatcher(tempDir, { debounceMs: 75 });
    const { batches } = createBatchQueue(watcher);

    await watcher.start();
    await delay(100);

    const ignoredDir = join(tempDir, "node_modules");
    await mkdir(ignoredDir);
    await writeFile(join(ignoredDir, "ignored.txt"), "nope");

    await delay(200);
    expect(batches).toHaveLength(0);
  });
});
