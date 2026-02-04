export interface ServerAuthConfig {
  keys?: string[];
}

const DEFAULT_ENV_VAR = "WELDR_API_KEYS";

function normalizeKeys(keys: string[]): string[] {
  const normalized = keys.map((key) => key.trim()).filter(Boolean);
  return Array.from(new Set(normalized));
}

export function parseEnvKeys(value: string | undefined): string[] {
  if (!value) {
    return [];
  }

  const parts = value.split(/[\s,]+/g);
  return normalizeKeys(parts);
}

export function resolveAuthKeys(
  config: ServerAuthConfig | undefined,
  env: NodeJS.ProcessEnv = process.env
): string[] {
  if (config?.keys) {
    return normalizeKeys(config.keys);
  }

  return parseEnvKeys(env[DEFAULT_ENV_VAR]);
}

export function isTokenValid(token: string | null | undefined, keys: string[]): boolean {
  if (!token) {
    return false;
  }

  return keys.includes(token);
}
