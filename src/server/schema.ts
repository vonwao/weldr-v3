import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export interface Migration {
  id: string;
  filename: string;
  sql: string;
}

const migrationsDir = join(dirname(fileURLToPath(import.meta.url)), "migrations");

export const MIGRATIONS: Migration[] = readdirSync(migrationsDir)
  .filter((filename) => filename.endsWith(".sql"))
  .sort()
  .map((filename) => {
    const sql = readFileSync(join(migrationsDir, filename), "utf8");
    return {
      id: filename.replace(/\.sql$/, ""),
      filename,
      sql,
    };
  });
