import type { Command } from "commander";

type CommandRegistrar = (program: Command) => void;

const registrars: CommandRegistrar[] = [];

export const registerCommands = (program: Command): void => {
  for (const register of registrars) {
    register(program);
  }
};
