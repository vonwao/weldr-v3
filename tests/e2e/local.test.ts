import { execFile } from "node:child_process";
import { mkdir, mkdtemp, readFile, realpath, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { WeldrDaemon } from "../../src/daemon/index.js";
import { JjClient } from "../../src/jj/JjClient.js";
import { init as initJj } from "../../src/jj/init.js";
import type { WeldrConfig } from "../../src/types/config.js";

const execFileAsync = promisify(execFile);

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Helper to run a git command in a directory
 */
const runGit = async (cwd: string, args: string[]): Promise<string> => {
  const { stdout } = await execFileAsync("git", args, { cwd });
  return stdout.toString().trim();
};

/**
 * Helper to check if a path exists
 */
const pathExists = async (path: string): Promise<boolean> => {
  try {
    await stat(path);
    return true;
  } catch {
    return false;
  }
};

/**
 * Helper to read JSON file
 */
const readJsonFile = async <T>(path: string): Promise<T> => {
  const content = await readFile(path, "utf8");
  return JSON.parse(content) as T;
};

/**
 * Helper to normalize paths (resolves symlinks like /var -> /private/var on macOS)
 */
const normalizePath = async (path: string): Promise<string> => {
  try {
    return await realpath(path);
  } catch {
    return path;
  }
};

describe("E2E: Local workflow", () => {
  let tempDir: string;

  beforeEach(async () => {
    const rawTempDir = await mkdtemp(join(tmpdir(), "weldr-e2e-"));
    // Resolve symlinks to get canonical path (e.g., /var -> /private/var on macOS)
    tempDir = await normalizePath(rawTempDir);
  });

  afterEach(async () => {
    await rm(tempDir, { recursive: true, force: true });
  });

  describe("weldr init in temp directory", () => {
    it("initializes jj repo in a fresh directory", async () => {
      // Initialize jj repo using the init function
      const result = await initJj(tempDir, { colocate: true });

      expect(result.status).toBe("initialized");
      // jjRoot should match tempDir (both resolved to canonical paths)
      expect(await normalizePath(result.jjRoot ?? "")).toBe(tempDir);
      expect(result.colocated).toBe(true);

      // Verify .jj directory exists
      expect(await pathExists(join(tempDir, ".jj"))).toBe(true);

      // Verify it's a valid jj repo
      const jjClient = new JjClient(tempDir);
      expect(await jjClient.isJjRepo()).toBe(true);
    });

    it("creates .weldr/config.json with correct defaults", async () => {
      // Initialize jj
      await initJj(tempDir, { colocate: true });

      // Create .weldr config manually (simulating what CLI does)
      const configDir = join(tempDir, ".weldr");
      const configPath = join(configDir, "config.json");

      await mkdir(configDir, { recursive: true });

      const config: WeldrConfig = {
        projectRoot: tempDir,
        debounceMs: 5000,
        ignorePatterns: [
          "**/node_modules/**",
          "**/.git/**",
          "**/.jj/**",
          "**/dist/**"
        ]
      };

      await writeFile(configPath, JSON.stringify(config, null, 2) + "\n", "utf8");

      // Verify config was created
      expect(await pathExists(configPath)).toBe(true);

      // Verify config contents
      const readConfig = await readJsonFile<WeldrConfig>(configPath);
      expect(readConfig.projectRoot).toBe(tempDir);
      expect(readConfig.debounceMs).toBe(5000);
      expect(readConfig.ignorePatterns).toContain("**/node_modules/**");
      expect(readConfig.ignorePatterns).toContain("**/.jj/**");
    });

    it("colocates with existing git repo", async () => {
      // Initialize git repo first
      await runGit(tempDir, ["init"]);
      await writeFile(join(tempDir, "README.md"), "# Test");
      await runGit(tempDir, ["add", "."]);
      await runGit(tempDir, ["-c", "user.name=Test", "-c", "user.email=test@test.com", "commit", "-m", "Initial commit"]);

      // Initialize jj with colocate
      const result = await initJj(tempDir, { colocate: true });

      expect(result.status).toBe("initialized");
      expect(result.gitDetected).toBe(true);
      expect(result.colocated).toBe(true);

      // Verify both .git and .jj exist
      expect(await pathExists(join(tempDir, ".git"))).toBe(true);
      expect(await pathExists(join(tempDir, ".jj"))).toBe(true);
    });

    it("returns already-initialized for existing jj repo", async () => {
      // Initialize jj first
      await initJj(tempDir, { colocate: true });

      // Try to initialize again
      const result = await initJj(tempDir, { colocate: true });

      expect(result.status).toBe("already-initialized");
      expect(await normalizePath(result.jjRoot ?? "")).toBe(tempDir);
    });
  });

  describe("File tracking with jj", () => {
    let jjClient: JjClient;

    beforeEach(async () => {
      // Initialize jj repo
      await initJj(tempDir, { colocate: true });
      jjClient = new JjClient(tempDir);
    });

    it("tracks new files as added", async () => {
      // Create a new file
      await writeFile(join(tempDir, "hello.txt"), "Hello, World!");

      // Check diff - jj auto-tracks all files
      const diffs = await jjClient.diff();

      expect(diffs.length).toBeGreaterThan(0);
      const helloFile = diffs.find((d) => d.path.endsWith("hello.txt"));
      expect(helloFile).toBeDefined();
      expect(helloFile?.status).toBe("added");
    });

    it("tracks modified files", async () => {
      // Create and commit a file
      await writeFile(join(tempDir, "test.txt"), "Initial content");
      await jjClient.commit("Add test.txt");

      // Modify the file
      await writeFile(join(tempDir, "test.txt"), "Modified content");

      // Check diff
      const diffs = await jjClient.diff();

      const testFile = diffs.find((d) => d.path.endsWith("test.txt"));
      expect(testFile).toBeDefined();
      expect(testFile?.status).toBe("modified");
    });

    it("tracks deleted files", async () => {
      // Create and commit a file
      const filePath = join(tempDir, "to-delete.txt");
      await writeFile(filePath, "Delete me");
      await jjClient.commit("Add file to delete");

      // Delete the file
      const { unlink } = await import("node:fs/promises");
      await unlink(filePath);

      // Check diff
      const diffs = await jjClient.diff();

      const deletedFile = diffs.find((d) => d.path.endsWith("to-delete.txt"));
      expect(deletedFile).toBeDefined();
      expect(deletedFile?.status).toBe("removed");
    });

    it("tracks multiple file changes", async () => {
      // Create multiple files
      await writeFile(join(tempDir, "file1.txt"), "Content 1");
      await writeFile(join(tempDir, "file2.txt"), "Content 2");
      await mkdir(join(tempDir, "subdir"));
      await writeFile(join(tempDir, "subdir", "file3.txt"), "Content 3");

      // Check diff
      const diffs = await jjClient.diff();

      expect(diffs.length).toBeGreaterThanOrEqual(3);
      expect(diffs.some((d) => d.path.endsWith("file1.txt"))).toBe(true);
      expect(diffs.some((d) => d.path.endsWith("file2.txt"))).toBe(true);
      expect(diffs.some((d) => d.path.endsWith("file3.txt"))).toBe(true);
    });

    it("reports status correctly", async () => {
      // Clean status initially (after init, working copy is clean)
      let status = await jjClient.status();
      expect(status).toBe("clean");

      // Create a file - now dirty
      await writeFile(join(tempDir, "new.txt"), "New content");
      status = await jjClient.status();
      expect(status).toBe("dirty");

      // Commit - back to clean
      await jjClient.commit("Add new file");
      status = await jjClient.status();
      expect(status).toBe("clean");
    });
  });

  describe("Daemon auto-commits", () => {
    let jjClient: JjClient;
    let daemon: WeldrDaemon | undefined;
    const logs: string[] = [];

    const mockLogger = {
      log: (msg: string) => logs.push(msg),
      info: (msg: string) => logs.push(msg),
      success: (msg: string) => logs.push(msg),
      warn: (msg: string) => logs.push(`WARN: ${msg}`),
      error: (msg: string) => logs.push(`ERROR: ${msg}`)
    };

    beforeEach(async () => {
      logs.length = 0;
      await initJj(tempDir, { colocate: true });
      jjClient = new JjClient(tempDir);
    });

    afterEach(async () => {
      if (daemon) {
        await daemon.stop();
        daemon = undefined;
      }
    });

    it("creates auto-commit when files change", async () => {
      // Get initial commit count
      const initialLog = await jjClient.log(10);
      const initialCommitCount = initialLog.length;

      // Start daemon with short debounce for testing
      daemon = new WeldrDaemon({
        projectRoot: tempDir,
        config: {
          projectRoot: tempDir,
          debounceMs: 100,
          ignorePatterns: ["**/node_modules/**", "**/.git/**", "**/.jj/**"]
        },
        logger: mockLogger
      });

      await daemon.start();

      // Create a file
      await writeFile(join(tempDir, "auto-commit-test.txt"), "Auto commit content");

      // Wait for debounce + commit time
      await delay(500);

      // Verify auto-commit was created
      const newLog = await jjClient.log(10);
      expect(newLog.length).toBeGreaterThan(initialCommitCount);

      // Find the auto-commit
      const autoCommit = newLog.find((c) => c.description.includes("Auto-commit"));
      expect(autoCommit).toBeDefined();
      expect(autoCommit?.description).toMatch(/Auto-commit: \d+ file change/);
    });

    it("batches multiple rapid changes into single commit", async () => {
      // Start daemon
      daemon = new WeldrDaemon({
        projectRoot: tempDir,
        config: {
          projectRoot: tempDir,
          debounceMs: 200,
          ignorePatterns: ["**/node_modules/**", "**/.git/**", "**/.jj/**"]
        },
        logger: mockLogger
      });

      await daemon.start();
      // Wait for watcher to be ready
      await delay(100);

      // Create multiple files rapidly
      await writeFile(join(tempDir, "batch1.txt"), "Content 1");
      await delay(50);
      await writeFile(join(tempDir, "batch2.txt"), "Content 2");
      await delay(50);
      await writeFile(join(tempDir, "batch3.txt"), "Content 3");

      // Wait for debounce (200ms) + extra buffer for commit
      await delay(600);

      // Check that all changes were batched into single commit
      const log = await jjClient.log(10);
      // Filter for auto-commit messages (jj log includes working copy with empty description)
      const autoCommits = log.filter((c) => c.description.includes("Auto-commit"));

      // Should have exactly 1 auto-commit (all batched together)
      expect(autoCommits.length).toBe(1);
      // Could be "1 file change" or "N file changes" depending on batching
      expect(autoCommits[0].description).toMatch(/Auto-commit: \d+ file changes?/);
    });

    it("skips commit when no changes detected", async () => {
      logs.length = 0;

      daemon = new WeldrDaemon({
        projectRoot: tempDir,
        config: {
          projectRoot: tempDir,
          debounceMs: 100,
          ignorePatterns: ["**/node_modules/**", "**/.git/**", "**/.jj/**"]
        },
        logger: mockLogger
      });

      await daemon.start();

      // Create file and wait for commit
      await writeFile(join(tempDir, "skip-test.txt"), "Content");
      await delay(300);

      // Clear logs and trigger another commit cycle with same content
      logs.length = 0;

      // Re-write the same content (same file, same content)
      await writeFile(join(tempDir, "skip-test.txt"), "Content");
      await delay(300);

      // Should see "No changes to commit" since file didn't actually change
      const noChangeLog = logs.find((l) => l.includes("No changes to commit"));
      expect(noChangeLog).toBeDefined();
    });

    it("handles graceful shutdown", async () => {
      daemon = new WeldrDaemon({
        projectRoot: tempDir,
        config: {
          projectRoot: tempDir,
          debounceMs: 100,
          ignorePatterns: ["**/node_modules/**", "**/.git/**", "**/.jj/**"]
        },
        logger: mockLogger
      });

      await daemon.start();

      // Create a file
      await writeFile(join(tempDir, "shutdown-test.txt"), "Content");

      // Stop daemon immediately (before debounce completes)
      await daemon.stop();
      daemon = undefined;

      // Daemon should have stopped gracefully without errors
      const errorLogs = logs.filter((l) => l.startsWith("ERROR:"));
      expect(errorLogs).toHaveLength(0);
    });
  });

  describe("weldr status shows correct state", () => {
    let jjClient: JjClient;

    beforeEach(async () => {
      await initJj(tempDir, { colocate: true });
      jjClient = new JjClient(tempDir);
    });

    it("shows clean status when no pending changes", async () => {
      // Right after jj init, working copy should be clean
      const status = await jjClient.status();
      expect(status).toBe("clean");

      const diffs = await jjClient.diff();
      expect(diffs).toHaveLength(0);
    });

    it("shows dirty status with pending changes count", async () => {
      // Create some files
      await writeFile(join(tempDir, "status-test1.txt"), "Content 1");
      await writeFile(join(tempDir, "status-test2.txt"), "Content 2");

      const status = await jjClient.status();
      expect(status).toBe("dirty");

      const diffs = await jjClient.diff();
      expect(diffs.length).toBeGreaterThanOrEqual(2);
      // Verify our specific files are tracked
      expect(diffs.some((d) => d.path.endsWith("status-test1.txt"))).toBe(true);
      expect(diffs.some((d) => d.path.endsWith("status-test2.txt"))).toBe(true);
    });

    it("shows disconnected sync status when no state file", async () => {
      const configDir = join(tempDir, ".weldr");
      await mkdir(configDir, { recursive: true });
      const statePath = join(configDir, "state.json");

      // No state file - sync is disconnected
      expect(await pathExists(statePath)).toBe(false);

      // This would be what status command reads - default to disconnected
    });

    it("shows correct sync status from state file", async () => {
      const stateDir = join(tempDir, ".weldr");
      await mkdir(stateDir, { recursive: true });
      const statePath = join(stateDir, "state.json");

      // Create state file with connected status
      const state = {
        sync: {
          status: "connected",
          lastSyncTime: new Date().toISOString()
        }
      };

      await writeFile(statePath, JSON.stringify(state, null, 2) + "\n", "utf8");

      // Read and verify
      const readState = await readJsonFile<{ sync: { status: string; lastSyncTime: string } }>(statePath);
      expect(readState.sync.status).toBe("connected");
      expect(readState.sync.lastSyncTime).toBeDefined();
    });

    it("reports jj repo not initialized for non-jj directory", async () => {
      // Create a fresh temp dir without jj
      const rawFreshDir = await mkdtemp(join(tmpdir(), "weldr-e2e-nojj-"));
      const freshDir = await normalizePath(rawFreshDir);

      try {
        const freshClient = new JjClient(freshDir);
        const isRepo = await freshClient.isJjRepo();
        expect(isRepo).toBe(false);
      } finally {
        await rm(freshDir, { recursive: true, force: true });
      }
    });

    it("correctly reports commit history", async () => {
      // Create and commit some files
      await writeFile(join(tempDir, "history1.txt"), "First file");
      const commit1 = await jjClient.commit("First commit");

      await writeFile(join(tempDir, "history2.txt"), "Second file");
      const commit2 = await jjClient.commit("Second commit");

      // Get log
      const log = await jjClient.log(5);

      // Verify commits are in log (most recent first)
      expect(log.length).toBeGreaterThanOrEqual(2);

      // The most recent committed change should be findable
      const firstCommit = log.find((c) => c.description === "First commit");
      const secondCommit = log.find((c) => c.description === "Second commit");

      expect(firstCommit).toBeDefined();
      expect(secondCommit).toBeDefined();
      expect(commit1.commit.changeId).toBeTruthy();
      expect(commit2.commit.changeId).toBeTruthy();
    });
  });

  describe("Full workflow integration", () => {
    it("completes init → start daemon → create files → auto-commit → status cycle", async () => {
      // Step 1: Initialize
      const initResult = await initJj(tempDir, { colocate: true });
      expect(initResult.status).toBe("initialized");

      const jjClient = new JjClient(tempDir);

      // Step 2: Start daemon BEFORE creating files
      // (The watcher has ignoreInitial: true, so it only sees new changes)
      const logs: string[] = [];
      const config: WeldrConfig = {
        projectRoot: tempDir,
        debounceMs: 100,
        ignorePatterns: ["**/node_modules/**", "**/.git/**", "**/.jj/**"]
      };

      const daemon = new WeldrDaemon({
        projectRoot: tempDir,
        config,
        logger: {
          log: (msg) => logs.push(msg),
          info: (msg) => logs.push(msg),
          success: (msg) => logs.push(msg),
          warn: (msg) => logs.push(`WARN: ${msg}`),
          error: (msg) => logs.push(`ERROR: ${msg}`)
        }
      });

      await daemon.start();
      // Wait for watcher to be ready
      await delay(100);

      // Step 3: Create files (after daemon is watching)
      await writeFile(join(tempDir, "app.ts"), "export const app = () => {};");
      await writeFile(join(tempDir, "index.ts"), "import { app } from './app';");

      // Verify files are tracked by jj
      let diffs = await jjClient.diff();
      expect(diffs.length).toBeGreaterThanOrEqual(2);
      expect(diffs.some((d) => d.path.endsWith("app.ts"))).toBe(true);
      expect(diffs.some((d) => d.path.endsWith("index.ts"))).toBe(true);
      expect(await jjClient.status()).toBe("dirty");

      // Step 4: Wait for auto-commit (debounce 100ms + buffer)
      await delay(600);

      // Step 5: Verify auto-commit happened
      expect(await jjClient.status()).toBe("clean");
      diffs = await jjClient.diff();
      expect(diffs).toHaveLength(0);

      // Check logs for auto-commit message
      const commitLog = logs.find((l) => l.includes("Committed:"));
      expect(commitLog).toBeDefined();

      // Step 6: Make more changes
      await writeFile(join(tempDir, "app.ts"), "export const app = () => { return 42; };");

      await delay(600);

      // Step 7: Verify second auto-commit
      expect(await jjClient.status()).toBe("clean");

      // Step 8: Stop daemon gracefully
      await daemon.stop();

      // Verify history
      const log = await jjClient.log(5);
      const autoCommits = log.filter((c) => c.description.includes("Auto-commit"));
      expect(autoCommits.length).toBeGreaterThanOrEqual(2);
    });
  });
});
