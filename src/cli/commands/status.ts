import { readFile, stat } from "node:fs/promises";
import { dirname, isAbsolute, join, resolve } from "node:path";
import chalk from "chalk";
import type { Command } from "commander";
import { JjClient } from "../../jj/JjClient.js";
import type { WeldrConfig } from "../../types/config.js";
import type { SyncStatus } from "../../types/events.js";
import { handleCliError } from "../utils/errors.js";
import { detail, setVerbose, warn } from "../utils/output.js";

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

const formatJjStatus = (status: string): string => {
  switch (status) {
    case "clean":
      return chalk.green("clean");
    case "dirty":
      return chalk.yellow("dirty");
    case "conflicts":
      return chalk.red("conflicts");
    case "not-initialized":
      return chalk.red("not initialized");
    default:
      return chalk.gray(status);
  }
};

const formatSyncStatus = (status: SyncStatus | string): string => {
  switch (status) {
    case "connected":
      return chalk.green("connected");
    case "syncing":
      return chalk.yellow("syncing");
    case "disconnected":
      return chalk.red("disconnected");
    default:
      return chalk.gray(status);
  }
};

const formatPendingChanges = (count: number): string => {
  if (count === 0) {
    return chalk.green("0");
  }
  return chalk.yellow(String(count));
};

const formatLastSync = (value: string): string => {
  if (value === "never") {
    return chalk.gray(value);
  }
  return chalk.cyan(value);
};

const renderStatusTable = (rows: Array<[string, string]>): string => {
  const labelWidth = Math.max(...rows.map(([label]) => label.length));
  return rows
    .map(([label, value]) => `${chalk.bold(label.padEnd(labelWidth))}  ${value}`)
    .join("\n");
};

export const registerStatusCommand = (program: Command): void => {
  program
    .command("status")
    .description("Show WELDR repository and sync status")
    .action(async () => {
      const cwd = process.cwd();
      const options = program.opts<{ config?: string; verbose?: boolean }>();
      setVerbose(Boolean(options.verbose));
      try {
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
        } catch (err) {
          handleCliError(err, { suggestInit: true });
          process.exitCode = 1;
          return;
        }

        const statePath = configPath
          ? join(dirname(configPath), STATE_FILE)
          : await findStatePath(cwd);
        const state = statePath
          ? await readJsonFile<WeldrState>(statePath)
          : undefined;
        const syncStatus = state?.sync?.status ?? "disconnected";
        const lastSyncTime = formatLastSyncTime(state?.sync?.lastSyncTime);

        const table = renderStatusTable([
          ["JJ status", formatJjStatus(jjStatusLabel)],
          ["Sync status", formatSyncStatus(syncStatus)],
          ["Pending changes", formatPendingChanges(pendingChanges)],
          ["Last sync", formatLastSync(lastSyncTime)]
        ]);

        console.log(table);

        if (jjStatusLabel === "not-initialized") {
          warn("jj repository not found.");
          detail("Run `weldr init` to initialize this directory.");
        }
      } catch (err) {
        handleCliError(err, { suggestInit: true });
        process.exitCode = 1;
      }
    });
};
