#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { Command } from "commander";
import { registerCommands } from "./commands/index.js";

type PackageJson = {
  name?: string;
  version?: string;
  description?: string;
};

const PACKAGE_JSON_URL = new URL("../../package.json", import.meta.url);

const readPackageJson = (): PackageJson => {
  try {
    const raw = readFileSync(PACKAGE_JSON_URL, "utf8");
    return JSON.parse(raw) as PackageJson;
  } catch {
    return {};
  }
};

const packageJson = readPackageJson();

const program = new Command();

program
  .name(packageJson.name ?? "weldr")
  .description(
    packageJson.description ??
      "Team + AI collaboration with automatic branch merging.",
  )
  .version(packageJson.version ?? "0.0.0")
  .showHelpAfterError()
  .option("--verbose", "Enable verbose logging")
  .option("--config <path>", "Path to a config file");

registerCommands(program);

program.parse(process.argv);
