import type { Command } from "commander";
import { registerInitCommand } from "./init.js";

type CommandRegistrar = (program: Command) => void;

const registrars: CommandRegistrar[] = [registerInitCommand];

export const registerCommands = (program: Command): void => {
  for (const register of registrars) {
    register(program);
  }
};
