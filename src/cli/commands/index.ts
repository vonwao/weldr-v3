import type { Command } from "commander";
import { registerInitCommand } from "./init.js";
import { registerStatusCommand } from "./status.js";

type CommandRegistrar = (program: Command) => void;

const registrars: CommandRegistrar[] = [registerInitCommand, registerStatusCommand];

export const registerCommands = (program: Command): void => {
  for (const register of registrars) {
    register(program);
  }
};
