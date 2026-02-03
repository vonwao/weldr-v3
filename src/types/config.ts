export interface WeldrConfig {
  projectRoot: string;
  debounceMs?: number;
  ignorePatterns?: string[];
  sync?: {
    url?: string;
    token?: string;
    projectId?: string;
    deviceId?: string;
  };
  jj?: {
    colocate?: boolean;
  };
}
