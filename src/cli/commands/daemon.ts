import { readFile, stat } from "node:fs/promises";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { URL } from "node:url";
import chokidar from "chokidar";
import type { Command } from "commander";
import { WeldrDaemon } from "../../daemon/index.js";
import { JjClient } from "../../jj/JjClient.js";
import type { WeldrConfig } from "../../types/config.js";
import type { DaemonLogger } from "../../daemon/index.js";
import { handleCliError } from "../utils/errors.js";
import { checkJjInstalled, checkNodeVersion, checkWritePermissions } from "../utils/prerequisites.js";
import { detail, error, info, setVerbose, success, warn } from "../utils/output.js";

const CONFIG_DIR = ".weldr";
const CONFIG_FILE = "config.json";
const DEFAULT_IGNORE_PATTERNS = [
  "**/node_modules/**",
  "**/.git/**",
  "**/.jj/**",
  "**/dist/**"
];

const resolveIgnoredPatterns = (
  config: WeldrConfig | undefined
): Array<string | RegExp> => {
  if (config?.ignorePatterns && config.ignorePatterns.length > 0) {
    return config.ignorePatterns;
  }
  return DEFAULT_IGNORE_PATTERNS;
};

const countWatchedFiles = async (
  rootPath: string,
  ignored: Array<string | RegExp>
): Promise<number> => {
  return await new Promise((resolveCount, rejectCount) => {
    let count = 0;
    const watcher = chokidar.watch(rootPath, {
      ignored,
      ignoreInitial: false,
      persistent: false
    });

    watcher.on("add", () => {
      count += 1;
    });
    watcher.on("error", (err) => {
      void watcher.close().finally(() => rejectCount(err));
    });
    watcher.on("ready", () => {
      void watcher
        .close()
        .then(() => resolveCount(count))
        .catch(rejectCount);
    });
  });
};

const createDaemonLogger = (): DaemonLogger => ({
  log: (message: string) => info(message),
  info: (message: string) => info(message),
  success: (message: string) => success(message),
  warn: (message: string) => warn(message),
  error: (message: string) => error(message)
});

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

const readJsonFile = async <T>(path: string): Promise<T | undefined> => {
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

interface DaemonOptions {
  syncUrl?: string;
  syncToken?: string;
}

export const registerDaemonCommand = (program: Command): void => {
  program
    .command("daemon")
    .description("Run the WELDR file watcher and auto-commit changes")
    .option("--sync-url <url>", "Sync server URL (ws://host:port?token=xxx)")
    .option("--sync-token <token>", "Sync server auth token (alternative to URL query param)")
    .action(async (daemonOpts: DaemonOptions) => {
      const cwd = process.cwd();
      const options = program.opts<{ config?: string; verbose?: boolean }>();
      setVerbose(Boolean(options.verbose));

      try {
        checkNodeVersion();
        await checkJjInstalled();

        const explicitConfig = options.config
          ? resolve(options.config)
          : undefined;

        if (explicitConfig && !(await fileExists(explicitConfig))) {
          error(`Config not found at ${explicitConfig}.`);
          process.exitCode = 1;
          return;
        }

        const configPath = explicitConfig ?? (await findConfigPath(cwd));
        const config = configPath
          ? await readJsonFile<WeldrConfig>(configPath)
          : undefined;
        const projectRoot = resolveProjectRoot(config, cwd, configPath);

        if (!configPath) {
          warn("No config found. Using defaults from current directory.");
        }

        await checkWritePermissions(projectRoot);

        const jjClient = new JjClient(projectRoot);
        const isRepo = await jjClient.isJjRepo();
        if (!isRepo) {
          error(`jj repository not found at ${projectRoot}`);
          detail("Run `weldr init` to initialize this directory.");
          process.exitCode = 1;
          return;
        }

        // Merge CLI sync options into config
        let syncUrl = daemonOpts.syncUrl;
        let syncToken = daemonOpts.syncToken;

        // Parse token from URL if present (ws://host:port?token=xxx)
        if (syncUrl && syncUrl.includes("?token=")) {
          const url = new URL(syncUrl);
          syncToken = syncToken ?? url.searchParams.get("token") ?? undefined;
          url.searchParams.delete("token");
          syncUrl = url.toString();
        }

        const mergedConfig: WeldrConfig = {
          ...config,
          projectRoot: config?.projectRoot ?? projectRoot,
          sync: {
            ...config?.sync,
            ...(syncUrl ? { url: syncUrl } : {}),
            ...(syncToken ? { token: syncToken } : {})
          }
        };

        if (syncUrl) {
          info(`Sync server: ${syncUrl}`);
        }

        const daemon = new WeldrDaemon({
          projectRoot,
          config: mergedConfig,
          logger: createDaemonLogger()
        });

        try {
          await daemon.start();
        } catch (err) {
          handleCliError(err, { suggestInit: true });
          process.exitCode = 1;
          return;
        }

        let fileCount: number | undefined;
        try {
          fileCount = await countWatchedFiles(
            projectRoot,
            resolveIgnoredPatterns(config)
          );
        } catch {
          fileCount = undefined;
        }

        const fileCountLabel =
          typeof fileCount === "number" ? ` (${fileCount} files)` : "";
        success(`Watching for changes in ${projectRoot}${fileCountLabel}`);

        let shuttingDown = false;
        const shutdown = async (signal: NodeJS.Signals): Promise<void> => {
          if (shuttingDown) {
            return;
          }
          shuttingDown = true;
          warn(`Received ${signal}. Shutting down...`);
          try {
            await daemon.stop();
            process.exit(0);
          } catch (err) {
            handleCliError(err);
            process.exit(1);
          }
        };

        process.on("SIGINT", () => {
          void shutdown("SIGINT");
        });
        process.on("SIGTERM", () => {
          void shutdown("SIGTERM");
        });
      } catch (err) {
        handleCliError(err, { suggestInit: true });
        process.exitCode = 1;
      }
    });
};
