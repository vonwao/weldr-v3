import { execFile } from "node:child_process";
import { stat } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

export interface CommandExecResult {
  stdout: string;
  stderr: string;
  exitCode: number;
}

export interface CommandRunnerOptions {
  cwd: string;
  env?: NodeJS.ProcessEnv;
}

export type CommandRunner = (
  command: string,
  args: string[],
  options: CommandRunnerOptions
) => Promise<CommandExecResult>;

export interface JjInitOptions {
  colocate?: boolean;
  jjPath?: string;
  gitPath?: string;
  env?: NodeJS.ProcessEnv;
  runner?: CommandRunner;
}

export type JjInitStatus =
  | "initialized"
  | "already-initialized"
  | "needs-colocation-choice";

export interface JjInitResult {
  status: JjInitStatus;
  path: string;
  targetPath: string;
  jjRoot?: string;
  gitDetected?: boolean;
  gitRoot?: string;
  colocated?: boolean;
}

export class JjInitError extends Error {
  readonly command: string;
  readonly args: string[];
  readonly result: CommandExecResult;

  constructor(command: string, args: string[], result: CommandExecResult) {
    super(`command failed (exit ${result.exitCode}): ${command} ${args.join(" ")}`);
    this.command = command;
    this.args = args;
    this.result = result;
    this.name = "JjInitError";
  }
}

const defaultRunner: CommandRunner = async (command, args, options) => {
  try {
    const { stdout, stderr } = await execFileAsync(command, args, {
      cwd: options.cwd,
      env: { ...process.env, ...options.env }
    });

    return {
      stdout: stdout?.toString() ?? "",
      stderr: stderr?.toString() ?? "",
      exitCode: 0
    };
  } catch (error) {
    const err = error as NodeJS.ErrnoException & {
      stdout?: string | Buffer;
      stderr?: string | Buffer;
      code?: number | string;
    };

    return {
      stdout: err.stdout?.toString() ?? "",
      stderr: err.stderr?.toString() ?? "",
      exitCode: typeof err.code === "number" ? err.code : 1
    };
  }
};

const execCommand = async (
  runner: CommandRunner,
  command: string,
  args: string[],
  options: CommandRunnerOptions,
  allowFailure = false
): Promise<CommandExecResult> => {
  const result = await runner(command, args, options);

  if (result.exitCode !== 0 && !allowFailure) {
    throw new JjInitError(command, args, result);
  }

  return result;
};

const pathExists = async (candidate: string): Promise<boolean> => {
  try {
    await stat(candidate);
    return true;
  } catch {
    return false;
  }
};

const detectGitRepo = async (
  runner: CommandRunner,
  gitPath: string,
  cwd: string,
  env?: NodeJS.ProcessEnv
): Promise<{ gitDetected: boolean; gitRoot?: string }> => {
  const rootResult = await execCommand(
    runner,
    gitPath,
    ["rev-parse", "--show-toplevel"],
    { cwd, env },
    true
  );

  if (rootResult.exitCode === 0) {
    const gitRoot = rootResult.stdout.trim();
    if (gitRoot.length > 0) {
      return { gitDetected: true, gitRoot };
    }
  }

  if (await pathExists(join(cwd, ".git"))) {
    return { gitDetected: true, gitRoot: cwd };
  }

  return { gitDetected: false };
};

const getColocationStatus = async (
  runner: CommandRunner,
  jjPath: string,
  cwd: string,
  env?: NodeJS.ProcessEnv
): Promise<boolean | undefined> => {
  const result = await execCommand(
    runner,
    jjPath,
    ["git", "colocation", "status"],
    { cwd, env },
    true
  );

  if (result.exitCode !== 0) {
    return undefined;
  }

  const output = result.stdout.toLowerCase();
  if (output.includes("currently colocated")) {
    return true;
  }
  if (output.includes("not colocated")) {
    return false;
  }

  return undefined;
};

export const init = async (
  path: string,
  options: JjInitOptions = {}
): Promise<JjInitResult> => {
  const runner = options.runner ?? defaultRunner;
  const jjPath = options.jjPath ?? "jj";
  const gitPath = options.gitPath ?? "git";
  const env = options.env;

  const jjRootResult = await execCommand(
    runner,
    jjPath,
    ["root"],
    { cwd: path, env },
    true
  );

  if (jjRootResult.exitCode === 0) {
    const jjRoot = jjRootResult.stdout.trim() || path;
    const colocated = await getColocationStatus(runner, jjPath, jjRoot, env);

    return {
      status: "already-initialized",
      path,
      targetPath: jjRoot,
      jjRoot,
      colocated
    };
  }

  const { gitDetected, gitRoot } = await detectGitRepo(
    runner,
    gitPath,
    path,
    env
  );
  const targetPath = gitRoot ?? path;

  if (gitDetected && options.colocate === undefined) {
    return {
      status: "needs-colocation-choice",
      path,
      targetPath,
      gitDetected,
      gitRoot
    };
  }

  const colocate = options.colocate ?? true;
  const initArgs = [
    "git",
    "init",
    colocate ? "--colocate" : "--no-colocate"
  ];

  await execCommand(runner, jjPath, initArgs, { cwd: targetPath, env });

  const newRootResult = await execCommand(
    runner,
    jjPath,
    ["root"],
    { cwd: targetPath, env },
    true
  );

  if (newRootResult.exitCode !== 0) {
    throw new Error("jj init succeeded but jj root failed");
  }

  const jjRoot = newRootResult.stdout.trim() || targetPath;

  return {
    status: "initialized",
    path,
    targetPath: jjRoot,
    jjRoot,
    gitDetected,
    gitRoot,
    colocated: colocate
  };
};
