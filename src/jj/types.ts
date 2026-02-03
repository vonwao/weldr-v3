export type JjStatus = "clean" | "dirty" | "conflicts";

export interface JjSignature {
  name: string;
  email: string;
  timestamp: string;
}

export interface Commit {
  commitId: string;
  changeId: string;
  parents: string[];
  description: string;
  author: JjSignature;
  committer: JjSignature;
}

export interface CommitResult {
  commit: Commit;
}

export type FileDiffStatus =
  | "added"
  | "modified"
  | "removed"
  | "copied"
  | "renamed"
  | "unknown";

export interface FileDiff {
  path: string;
  status: FileDiffStatus;
}

export interface JjExecResult {
  stdout: string;
  stderr: string;
  exitCode: number;
}

export interface JjExecOptions {
  allowFailure?: boolean;
  env?: NodeJS.ProcessEnv;
  cwd?: string;
}
