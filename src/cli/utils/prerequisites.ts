import { access, stat } from "node:fs/promises";
import { constants } from "node:fs";
import { execFile } from "node:child_process";
import { resolve } from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

export type PrerequisiteCode =
  | "JJ_NOT_INSTALLED"
  | "JJ_UNAVAILABLE"
  | "NODE_VERSION"
  | "WRITE_PERMISSION"
  | "NOT_A_DIRECTORY"
  | "NOT_FOUND";

export interface PrerequisiteErrorOptions {
  path?: string;
  currentVersion?: string;
  requiredVersion?: string;
  details?: string;
}

export class PrerequisiteError extends Error {
  readonly code: PrerequisiteCode;
  readonly path?: string;
  readonly currentVersion?: string;
  readonly requiredVersion?: string;
  readonly details?: string;

  constructor(
    code: PrerequisiteCode,
    message: string,
    options: PrerequisiteErrorOptions = {}
  ) {
    super(message);
    this.code = code;
    this.path = options.path;
    this.currentVersion = options.currentVersion;
    this.requiredVersion = options.requiredVersion;
    this.details = options.details;
    this.name = "PrerequisiteError";
  }
}

export const checkJjInstalled = async (): Promise<void> => {
  try {
    await execFileAsync("jj", ["--version"]);
  } catch (error) {
    const err = error as NodeJS.ErrnoException & {
      stdout?: string | Buffer;
      stderr?: string | Buffer;
      code?: number | string;
    };

    if (err.code === "ENOENT") {
      throw new PrerequisiteError("JJ_NOT_INSTALLED", "jj is not installed");
    }

    const detailsRaw = err.stderr ?? err.stdout;
    const details =
      typeof detailsRaw === "string"
        ? detailsRaw
        : detailsRaw?.toString() ?? err.message;

    throw new PrerequisiteError("JJ_UNAVAILABLE", "Unable to run jj", {
      details: details.trim()
    });
  }
};

export const checkNodeVersion = (): void => {
  const version = process.versions.node;
  const major = Number.parseInt(version.split(".")[0] ?? "", 10);

  if (!Number.isFinite(major)) {
    throw new PrerequisiteError("NODE_VERSION", "Unable to determine Node.js version", {
      currentVersion: version,
      requiredVersion: "18"
    });
  }

  if (major < 18) {
    throw new PrerequisiteError("NODE_VERSION", "Node.js 18+ is required", {
      currentVersion: version,
      requiredVersion: "18"
    });
  }
};

export const checkWritePermissions = async (dir: string): Promise<void> => {
  const target = resolve(dir);
  let stats;

  try {
    stats = await stat(target);
  } catch (error) {
    const err = error as NodeJS.ErrnoException;
    if (err.code === "ENOENT") {
      throw new PrerequisiteError("NOT_FOUND", `${target} does not exist`, {
        path: target
      });
    }
    throw err;
  }

  if (!stats.isDirectory()) {
    throw new PrerequisiteError("NOT_A_DIRECTORY", `${target} is not a directory`, {
      path: target
    });
  }

  try {
    await access(target, constants.W_OK | constants.X_OK);
  } catch (error) {
    const err = error as NodeJS.ErrnoException;
    if (err.code === "EACCES" || err.code === "EPERM") {
      throw new PrerequisiteError("WRITE_PERMISSION", `Permission denied: ${target}`, {
        path: target
      });
    }
    throw err;
  }
};

export const runPrerequisiteChecks = async (dir: string): Promise<void> => {
  checkNodeVersion();
  await checkJjInstalled();
  await checkWritePermissions(dir);
};
