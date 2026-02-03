export interface WeldrConfig {
  projectRoot: string;
  debounceMs?: number;
  ignorePatterns?: string[];
  sync?: {
    url?: string;
    token?: string;
  };
  jj?: {
    colocate?: boolean;
  };
}
