import chalk from "chalk";
import ora, { type Ora } from "ora";

const CHECK_ICON = "✓";
const ERROR_ICON = "✗";
const WARNING_ICON = "⚠";

export const info = (message: string): void => {
  console.log(chalk.blue(message));
};

export const success = (message: string): void => {
  console.log(chalk.green(`${CHECK_ICON} ${message}`));
};

export const error = (message: string): void => {
  console.error(chalk.red(`${ERROR_ICON} ${message}`));
};

export const warn = (message: string): void => {
  console.warn(chalk.yellow(`${WARNING_ICON} ${message}`));
};

export const spinner = (message: string): Ora => {
  const instance = ora({ text: message, color: "cyan" });
  instance.start();
  return instance;
};
