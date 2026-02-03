import { readFile, stat } from "node:fs/promises";
import { dirname, isAbsolute, join, resolve } from "node:path";
import type { Command } from "commander";
import { WeldrDaemon } from "../../daemon/index.js";
import type { WeldrConfig } from "../../types/config.js";

const CONFIG_DIR = ".weldr";
const CONFIG_FILE = "config.json";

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

export const registerDaemonCommand = (program: Command): void => {
  program
    .command("daemon")
    .description("Run the WELDR file watcher and auto-commit changes")
    .action(async () => {
      const cwd = process.cwd();
      const options = program.opts<{ config?: string }>();
      const explicitConfig = options.config
        ? resolve(options.config)
        : undefined;

      if (explicitConfig && !(await fileExists(explicitConfig))) {
        console.error(`Config not found at ${explicitConfig}.`);
        process.exitCode = 1;
        return;
      }

      const configPath = explicitConfig ?? (await findConfigPath(cwd));
      const config = configPath
        ? await readJsonFile<WeldrConfig>(configPath)
        : undefined;
      const projectRoot = resolveProjectRoot(config, cwd, configPath);

      if (!configPath) {
        console.log("No config found. Using defaults from current directory.");
      }

      const daemon = new WeldrDaemon({ projectRoot, config });

      try {
        await daemon.start();
      } catch (error) {
        const message =
          error instanceof Error
            ? error.message
            : "Unable to start WELDR daemon.";
        console.error(message);
        process.exitCode = 1;
        return;
      }

      console.log(
        `WELDR daemon running. Watching ${projectRoot}. Press Ctrl+C to stop.`
      );

      let shuttingDown = false;
      const shutdown = async (signal: NodeJS.Signals): Promise<void> => {
        if (shuttingDown) {
          return;
        }
        shuttingDown = true;
        console.log(`Received ${signal}. Shutting down...`);
        try {
          await daemon.stop();
          process.exit(0);
        } catch (error) {
          const message =
            error instanceof Error
              ? error.message
              : "Error while shutting down WELDR daemon.";
          console.error(message);
          process.exit(1);
        }
      };

      process.on("SIGINT", () => {
        void shutdown("SIGINT");
      });
      process.on("SIGTERM", () => {
        void shutdown("SIGTERM");
      });
    });
};
