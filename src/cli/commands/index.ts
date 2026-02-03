import type { Command } from "commander";
import { registerInitCommand } from "./init.js";
import { registerStatusCommand } from "./status.js";
import { registerDaemonCommand } from "./daemon.js";

type CommandRegistrar = (program: Command) => void;

const registrars: CommandRegistrar[] = [
  registerInitCommand,
  registerStatusCommand,
  registerDaemonCommand
];

export const registerCommands = (program: Command): void => {
  for (const register of registrars) {
    register(program);
  }
};
