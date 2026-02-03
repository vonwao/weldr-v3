import { JjCommandError } from "../../jj/JjClient.js";
import { JjInitError } from "../../jj/init.js";
import { detail, debug, error } from "./output.js";
import { PrerequisiteError } from "./prerequisites.js";

export interface CliErrorOptions {
  suggestInit?: boolean;
}

type ErrnoLike = NodeJS.ErrnoException & {
  code?: string | number;
  path?: string;
  port?: number;
};

const isErrnoLike = (value: unknown): value is ErrnoLike => {
  return Boolean(value && typeof value === "object" && "code" in value);
};

const renderLines = (message: string): void => {
  const lines = message.split(/\r?\n/).filter((line) => line.length > 0);
  for (const line of lines) {
    detail(line);
  }
};

const renderJjInstallHelp = (): void => {
  detail("Install jj: https://martinvonz.github.io/jj/latest/install/");
  detail("macOS:  brew install jj");
  detail("Linux:  cargo install jj-cli");
};

const renderJjErrorOutput = (stderr?: string, stdout?: string): void => {
  const trimmed = (stderr ?? "").trim() || (stdout ?? "").trim();
  if (!trimmed) {
    return;
  }
  renderLines(trimmed);
};

const isMissingRepoMessage = (message: string): boolean => {
  return /jj repository not found|not a jj repo|not in a jj repo/i.test(message);
};

export const handleCliError = (err: unknown, options: CliErrorOptions = {}): void => {
  if (err instanceof PrerequisiteError) {
    switch (err.code) {
      case "JJ_NOT_INSTALLED":
        error("jj is not installed");
        renderJjInstallHelp();
        break;
      case "JJ_UNAVAILABLE":
        error("Unable to run jj");
        if (err.details) {
          renderLines(err.details);
        }
        break;
      case "NODE_VERSION": {
        const current = err.currentVersion ? ` (current ${err.currentVersion})` : "";
        error(`Node.js 18+ is required${current}`);
        if (err.requiredVersion) {
          detail(`Install Node.js ${err.requiredVersion} or newer.`);
        }
        break;
      }
      case "WRITE_PERMISSION":
        error(err.message);
        break;
      case "NOT_FOUND":
      case "NOT_A_DIRECTORY":
        error(err.message);
        break;
      default:
        error(err.message);
        break;
    }
    debug(err.stack ?? err.message);
    return;
  }

  if (err instanceof JjInitError) {
    error("jj command failed");
    renderJjErrorOutput(err.result.stderr, err.result.stdout);
    debug(err.command);
    debug(err.stack ?? err.message);
    return;
  }

  if (err instanceof JjCommandError) {
    error("jj command failed");
    renderJjErrorOutput(err.result.stderr, err.result.stdout);
    debug(err.command);
    debug(err.stack ?? err.message);
    return;
  }

  if (isErrnoLike(err)) {
    const code = String(err.code ?? "");
    if (code === "EACCES" || code === "EPERM") {
      const pathLabel = err.path ?? "unknown path";
      error(`Permission denied: ${pathLabel}`);
      debug((err as Error).stack ?? String(err));
      return;
    }

    if (code === "EADDRINUSE") {
      const portLabel =
        typeof err.port === "number" ? `Port ${err.port}` : "Port";
      error(`${portLabel} is already in use`);
      detail("Try a different port.");
      debug((err as Error).stack ?? String(err));
      return;
    }
  }

  if (err instanceof Error) {
    if (options.suggestInit && isMissingRepoMessage(err.message)) {
      error(err.message);
      detail("Run `weldr init` to initialize this directory.");
    } else {
      error(err.message);
    }
    debug(err.stack ?? err.message);
    return;
  }

  error("Unknown error");
};
