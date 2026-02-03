export type FileChangeType = "add" | "modify" | "delete";

export interface FileChange {
  type: FileChangeType;
  path: string;
  timestamp?: number;
}

export type SyncStatus = "connected" | "disconnected" | "syncing";

export type JjStatus = "clean" | "dirty" | "conflicts";
