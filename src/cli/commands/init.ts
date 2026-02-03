import { mkdir, stat, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import type { Command } from "commander";
import { init as initJj } from "../../jj/init.js";
import type { WeldrConfig } from "../../types/config.js";
import { handleCliError } from "../utils/errors.js";
import { runPrerequisiteChecks } from "../utils/prerequisites.js";
import { info, setVerbose, spinner, success } from "../utils/output.js";

const DEFAULT_DEBOUNCE_MS = 5000;
const DEFAULT_IGNORE_PATTERNS = [
  "**/node_modules/**",
  "**/.git/**",
  "**/.jj/**",
  "**/dist/**"
];

const buildDefaultConfig = (
  projectRoot: string,
  colocate?: boolean
): WeldrConfig => {
  const config: WeldrConfig = {
    projectRoot,
    debounceMs: DEFAULT_DEBOUNCE_MS,
    ignorePatterns: [...DEFAULT_IGNORE_PATTERNS]
  };

  if (typeof colocate === "boolean") {
    config.jj = { colocate };
  }

  return config;
};

const ensureConfig = async (
  projectRoot: string,
  colocate?: boolean
): Promise<{ configPath: string; created: boolean }> => {
  const configDir = join(projectRoot, ".weldr");
  const configPath = join(configDir, "config.json");

  try {
    await stat(configPath);
    return { configPath, created: false };
  } catch (error) {
    const err = error as NodeJS.ErrnoException;
    if (err.code !== "ENOENT") {
      throw err;
    }

    await mkdir(configDir, { recursive: true });
    const config = buildDefaultConfig(projectRoot, colocate);
    const payload = `${JSON.stringify(config, null, 2)}\n`;
    await writeFile(configPath, payload, "utf8");
    return { configPath, created: true };
  }
};

const formatInitSummary = (
  status: "initialized" | "already-initialized",
  projectRoot: string,
  configPath: string,
  configCreated: boolean,
  colocated?: boolean
): string[] => {
  const lines: string[] = [];

  if (status === "already-initialized") {
    lines.push(`JJ repo already initialized in ${projectRoot}.`);
  } else {
    lines.push(`Initialized JJ repo in ${projectRoot}.`);
  }

  if (typeof colocated === "boolean") {
    lines.push(`Colocation: ${colocated ? "enabled" : "disabled"}.`);
  }

  lines.push(
    configCreated
      ? `Created config at ${configPath}.`
      : `Config already exists at ${configPath}.`
  );

  lines.push("Next steps:");
  lines.push("1. Run `weldr daemon` to start watching for changes.");
  lines.push("2. Run `weldr status` to check project status.");

  return lines;
};

export const registerInitCommand = (program: Command): void => {
  program
    .command("init")
    .description("Initialize a WELDR project in the current directory")
    .action(async () => {
      const cwd = process.cwd();
      const options = program.opts<{ verbose?: boolean }>();
      setVerbose(Boolean(options.verbose));

      try {
        await runPrerequisiteChecks(cwd);
      } catch (err) {
        handleCliError(err);
        process.exitCode = 1;
        return;
      }

      const spin = spinner("Initializing WELDR...");

      try {
        const initResult = await initJj(cwd, { colocate: true });
        const projectRoot = resolve(
          initResult.jjRoot ?? initResult.targetPath ?? cwd
        );

        const { configPath, created } = await ensureConfig(
          projectRoot,
          initResult.colocated
        );

        const summary = formatInitSummary(
          initResult.status === "already-initialized"
            ? "already-initialized"
            : "initialized",
          projectRoot,
          configPath,
          created,
          initResult.colocated
        );

        spin.stop();
        success("Initialization complete.");

        for (const line of summary) {
          info(line);
        }
      } catch (err) {
        spin.stop();
        handleCliError(err);
        process.exitCode = 1;
      }
    });
};
