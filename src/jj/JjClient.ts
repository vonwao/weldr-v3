import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type {
  Commit,
  CommitResult,
  FileDiff,
  FileDiffStatus,
  JjExecOptions,
  JjExecResult,
  JjSignature,
  JjStatus
} from "./types.js";

const execFileAsync = promisify(execFile);

interface JjRunnerOptions {
  cwd: string;
  env?: NodeJS.ProcessEnv;
  jjPath: string;
}

type JjRunner = (args: string[], options: JjRunnerOptions) => Promise<JjExecResult>;

export interface JjClientOptions {
  jjPath?: string;
  runner?: JjRunner;
}

interface JjCommitJson {
  commit_id?: string;
  change_id?: string;
  parents?: string[];
  description?: string;
  author?: JjSignature;
  committer?: JjSignature;
}

const DIFF_STATUS_MAP: Record<string, FileDiffStatus> = {
  added: "added",
  modified: "modified",
  removed: "removed",
  copied: "copied",
  renamed: "renamed"
};

const normalizeSignature = (signature?: JjSignature): JjSignature => ({
  name: signature?.name ?? "",
  email: signature?.email ?? "",
  timestamp: signature?.timestamp ?? ""
});

const normalizeDescription = (description?: string): string => {
  if (!description) {
    return "";
  }
  return description.replace(/\n+$/, "");
};

const parseLogOutput = (output: string): Commit[] => {
  return output
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .map((line) => {
      const parsed = JSON.parse(line) as JjCommitJson;
      return {
        commitId: parsed.commit_id ?? "",
        changeId: parsed.change_id ?? "",
        parents: parsed.parents ?? [],
        description: normalizeDescription(parsed.description),
        author: normalizeSignature(parsed.author),
        committer: normalizeSignature(parsed.committer)
      };
    });
};

const parseDiffOutput = (output: string): FileDiff[] => {
  return output
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .map((line) => {
      const tabIndex = line.lastIndexOf("\t");
      if (tabIndex === -1) {
        return { path: line, status: "unknown" };
      }

      const path = line.slice(0, tabIndex);
      const statusRaw = line.slice(tabIndex + 1).toLowerCase();
      const status = DIFF_STATUS_MAP[statusRaw] ?? "unknown";
      return { path, status };
    });
};

export class JjCommandError extends Error {
  readonly args: string[];
  readonly result: JjExecResult;
  readonly command: string;

  constructor(jjPath: string, args: string[], result: JjExecResult) {
    super(
      `jj command failed (exit ${result.exitCode}): ${jjPath} ${args.join(" ")}`
    );
    this.args = args;
    this.result = result;
    this.command = `${jjPath} ${args.join(" ")}`;
    this.name = "JjCommandError";
  }
}

const defaultRunner: JjRunner = async (args, options) => {
  try {
    const { stdout, stderr } = await execFileAsync(options.jjPath, args, {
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

export class JjClient {
  private readonly cwd: string;
  private readonly jjPath: string;
  private readonly runner: JjRunner;

  constructor(cwd: string, options: JjClientOptions = {}) {
    this.cwd = cwd;
    this.jjPath = options.jjPath ?? "jj";
    this.runner = options.runner ?? defaultRunner;
  }

  async exec(args: string[], options: JjExecOptions = {}): Promise<JjExecResult> {
    const result = await this.runner(args, {
      cwd: options.cwd ?? this.cwd,
      env: options.env,
      jjPath: this.jjPath
    });

    if (result.exitCode !== 0 && !options.allowFailure) {
      throw new JjCommandError(this.jjPath, args, result);
    }

    return result;
  }

  async isJjRepo(): Promise<boolean> {
    const result = await this.exec(["root"], { allowFailure: true });
    return result.exitCode === 0;
  }

  async status(): Promise<JjStatus> {
    const conflictResult = await this.exec([
      "log",
      "-r",
      "@",
      "-T",
      "stringify(conflict)",
      "--no-graph"
    ]);

    if (conflictResult.stdout.trim() === "true") {
      return "conflicts";
    }

    const diffResult = await this.exec(["diff", "-T", 'path ++ "\\n"']);
    return diffResult.stdout.trim().length > 0 ? "dirty" : "clean";
  }

  async log(limit?: number): Promise<Commit[]> {
    if (limit !== undefined && limit <= 0) {
      return [];
    }

    const args = ["log", "-T", 'json(self) ++ "\\n"', "--no-graph"];
    if (limit !== undefined) {
      args.push("-n", String(limit));
    }

    const result = await this.exec(args);
    return parseLogOutput(result.stdout);
  }

  async commit(message: string): Promise<CommitResult> {
    await this.exec(["commit", "-m", message]);

    const logResult = await this.exec([
      "log",
      "-r",
      "@-",
      "-T",
      'json(self) ++ "\\n"',
      "--no-graph",
      "-n",
      "1"
    ]);

    const commits = parseLogOutput(logResult.stdout);
    if (commits.length === 0) {
      throw new Error("jj commit succeeded but no commit data was returned");
    }

    return { commit: commits[0] };
  }

  async diff(): Promise<FileDiff[]> {
    const result = await this.exec([
      "diff",
      "-T",
      'path ++ "\\t" ++ status ++ "\\n"'
    ]);

    return parseDiffOutput(result.stdout);
  }

  async undo(): Promise<void> {
    await this.exec(["undo"]);
  }
}
