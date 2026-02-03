import { readFile, stat } from "node:fs/promises";
import { dirname, isAbsolute, join, resolve } from "node:path";
import type { Command } from "commander";
import { JjClient } from "../../jj/JjClient.js";
import type { WeldrConfig } from "../../types/config.js";
import type { SyncStatus } from "../../types/events.js";

const CONFIG_DIR = ".weldr";
const CONFIG_FILE = "config.json";
const STATE_FILE = "state.json";

interface WeldrState {
  sync?: {
    status?: SyncStatus;
    lastSyncTime?: string;
  };
}

const fileExists = async (path: string): Promise<boolean> => {
  try {
    await stat(path);
    return true;
  } catch (error) {
    const err = error as NodeJS.ErrnoException;
    if (err.code === "ENOENT") {
      return false;
    }
    throw err;
  }
};

const findConfigPath = async (startDir: string): Promise<string | undefined> => {
  let current = resolve(startDir);

  while (true) {
    const candidate = join(current, CONFIG_DIR, CONFIG_FILE);
    if (await fileExists(candidate)) {
      return candidate;
    }

    const parent = dirname(current);
    if (parent === current) {
      return undefined;
    }
    current = parent;
  }
};

const findStatePath = async (startDir: string): Promise<string | undefined> => {
  let current = resolve(startDir);

  while (true) {
    const candidate = join(current, CONFIG_DIR, STATE_FILE);
    if (await fileExists(candidate)) {
      return candidate;
    }

    const parent = dirname(current);
    if (parent === current) {
      return undefined;
    }
    current = parent;
  }
};

const readJsonFile = async <T>(
  path: string
): Promise<T | undefined> => {
  try {
    const raw = await readFile(path, "utf8");
    return JSON.parse(raw) as T;
  } catch {
    return undefined;
  }
};

const resolveProjectRoot = (
  config: WeldrConfig | undefined,
  cwd: string,
  configPath?: string
): string => {
  if (!config?.projectRoot) {
    return cwd;
  }

  if (isAbsolute(config.projectRoot)) {
    return config.projectRoot;
  }

  if (configPath) {
    return resolve(dirname(configPath), config.projectRoot);
  }

  return resolve(cwd, config.projectRoot);
};

const formatLastSyncTime = (value?: string): string => {
  if (!value) {
    return "never";
  }

  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    return value;
  }

  return parsed.toISOString();
};

export const registerStatusCommand = (program: Command): void => {
  program
    .command("status")
    .description("Show WELDR repository and sync status")
    .action(async () => {
      const cwd = process.cwd();
      const options = program.opts<{ config?: string }>();
      const explicitConfig = options.config
        ? resolve(options.config)
        : undefined;
      const configPath = explicitConfig ?? (await findConfigPath(cwd));
      const config = configPath
        ? await readJsonFile<WeldrConfig>(configPath)
        : undefined;
      const projectRoot = resolveProjectRoot(config, cwd, configPath);

      const jjClient = new JjClient(projectRoot);
      let jjStatusLabel = "unknown";
      let pendingChanges = 0;

      try {
        const isRepo = await jjClient.isJjRepo();
        if (!isRepo) {
          jjStatusLabel = "not-initialized";
        } else {
          const [status, diffs] = await Promise.all([
            jjClient.status(),
            jjClient.diff()
          ]);
          jjStatusLabel = status;
          pendingChanges = diffs.length;
        }
      } catch (error) {
        const message =
          error instanceof Error
            ? error.message
            : "Unknown error while checking jj status.";
        console.error(message);
        process.exitCode = 1;
      }

      const statePath = configPath
        ? join(dirname(configPath), STATE_FILE)
        : await findStatePath(cwd);
      const state = statePath
        ? await readJsonFile<WeldrState>(statePath)
        : undefined;
      const syncStatus = state?.sync?.status ?? "disconnected";
      const lastSyncTime = formatLastSyncTime(state?.sync?.lastSyncTime);

      console.log(`JJ status: ${jjStatusLabel}`);
      console.log(`Sync status: ${syncStatus}`);
      console.log(`Pending changes: ${pendingChanges}`);
      console.log(`Last sync: ${lastSyncTime}`);
    });
};
