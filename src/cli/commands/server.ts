import type { Command } from "commander";
import { MockSyncServer } from "../../server/index.js";
import { DEFAULT_DB_PATH, resolveDbPath } from "../../server/db.js";
import { parseEnvKeys, resolveAuthKeys, type ServerAuthConfig } from "../../server/auth.js";
import { handleCliError } from "../utils/errors.js";
import { detail, setVerbose, warn } from "../utils/output.js";

const DEFAULT_PORT = 8080;
const DEFAULT_HOST = "0.0.0.0";

interface ServerOptions {
  port?: string;
  host?: string;
  db?: string;
  authKeys?: string;
}

const parsePort = (value: string): number => {
  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed) || parsed < 1 || parsed > 65535) {
    throw new Error(`Invalid port: ${value}. Use a value between 1 and 65535.`);
  }
  return parsed;
};

const resolveDbOption = (value?: string): string => {
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (trimmed.length === 0) {
      throw new Error("Database path cannot be empty.");
    }
    return trimmed;
  }

  const envValue = process.env.WELDR_DB_PATH;
  if (typeof envValue === "string" && envValue.trim().length > 0) {
    return envValue.trim();
  }

  return DEFAULT_DB_PATH;
};

const resolveAuthConfig = (value?: string): ServerAuthConfig | undefined => {
  if (typeof value !== "string") {
    return undefined;
  }

  const keys = parseEnvKeys(value);
  if (keys.length === 0) {
    throw new Error("No valid auth keys provided.");
  }

  return { keys };
};

export const registerServerCommand = (program: Command): void => {
  program
    .command("server")
    .description("Run the WELDR sync server")
    .option("--port <port>", "Port to listen on (default: 8080)")
    .option("--host <host>", "Host to bind to (default: 0.0.0.0)")
    .option("--db <path>", `SQLite database path (default: ${DEFAULT_DB_PATH})`)
    .option(
      "--auth-keys <keys>",
      "Comma-separated API keys (or use WELDR_API_KEYS env)"
    )
    .action(async (options: ServerOptions, command: Command) => {
      const globalOptions =
        typeof command.optsWithGlobals === "function"
          ? command.optsWithGlobals()
          : program.opts();
      setVerbose(Boolean(globalOptions.verbose));

      try {
        const port = parsePort(options.port ?? String(DEFAULT_PORT));
        const host = options.host?.trim() || DEFAULT_HOST;
        if (host.length === 0) {
          throw new Error("Host cannot be empty.");
        }

        const dbPath = resolveDbOption(options.db);
        const authConfig = resolveAuthConfig(options.authKeys);
        const resolvedKeys = resolveAuthKeys(authConfig);

        if (resolvedKeys.length === 0) {
          warn("No auth keys configured. Clients will be rejected.");
          detail("Set --auth-keys or WELDR_API_KEYS to allow connections.");
        }

        detail(`Database: ${resolveDbPath(dbPath)}`);
        detail(`Auth keys: ${resolvedKeys.length}`);

        const server = new MockSyncServer({
          port,
          host,
          dbPath,
          auth: authConfig
        });

        await server.start();

        let shuttingDown = false;
        const shutdown = async (signal: NodeJS.Signals): Promise<void> => {
          if (shuttingDown) {
            return;
          }
          shuttingDown = true;
          warn(`Received ${signal}. Shutting down...`);
          await server.stop();
          process.exit(0);
        };

        process.on("SIGINT", () => {
          void shutdown("SIGINT");
        });
        process.on("SIGTERM", () => {
          void shutdown("SIGTERM");
        });
      } catch (err) {
        handleCliError(err);
        process.exitCode = 1;
      }
    });
};
