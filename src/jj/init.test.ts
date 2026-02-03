import { describe, expect, it, vi } from "vitest";
import type { CommandExecResult, CommandRunner } from "./init.js";
import { init } from "./init.js";

const makeResult = (
  stdout = "",
  exitCode = 0,
  stderr = ""
): CommandExecResult => ({
  stdout,
  stderr,
  exitCode
});

describe("jj init", () => {
  it("returns already-initialized when jj root succeeds", async () => {
    const runner = vi.fn<Parameters<CommandRunner>, ReturnType<CommandRunner>>(
      async (command, args, _options) => {
        void _options;
        if (command === "jj" && args[0] === "root") {
          return makeResult("/repo\n");
        }
        if (command === "jj" && args[0] === "git") {
          return makeResult("Workspace is currently colocated with Git.\n");
        }
        throw new Error(`Unexpected command: ${command} ${args.join(" ")}`);
      }
    );

    const result = await init("/repo", { runner });

    expect(result.status).toBe("already-initialized");
    expect(result.jjRoot).toBe("/repo");
    expect(result.colocated).toBe(true);
  });

  it("offers colocation when a git repo is detected", async () => {
    const runner = vi.fn<Parameters<CommandRunner>, ReturnType<CommandRunner>>(
      async (command, args, _options) => {
        void _options;
        if (command === "jj" && args[0] === "root") {
          return makeResult("", 1);
        }
        if (command === "git" && args[0] === "rev-parse") {
          return makeResult("/repo\n");
        }
        throw new Error(`Unexpected command: ${command} ${args.join(" ")}`);
      }
    );

    const result = await init("/repo/sub", { runner });

    expect(result.status).toBe("needs-colocation-choice");
    expect(result.targetPath).toBe("/repo");
    expect(result.gitDetected).toBe(true);
    expect(
      runner.mock.calls.some(
        ([command, args]) => command === "jj" && args[0] === "git"
      )
    ).toBe(false);
  });

  it("initializes with colocation when requested", async () => {
    let rootCalls = 0;
    const runner = vi.fn<Parameters<CommandRunner>, ReturnType<CommandRunner>>(
      async (command, args, _options) => {
        void _options;
        if (command === "jj" && args[0] === "root") {
          rootCalls += 1;
          return rootCalls === 1 ? makeResult("", 1) : makeResult("/repo\n");
        }
        if (command === "git" && args[0] === "rev-parse") {
          return makeResult("/repo\n");
        }
        if (command === "jj" && args[0] === "git" && args[1] === "init") {
          return makeResult();
        }
        throw new Error(`Unexpected command: ${command} ${args.join(" ")}`);
      }
    );

    const result = await init("/repo", { runner, colocate: true });

    expect(result.status).toBe("initialized");
    expect(result.colocated).toBe(true);

    const initCall = runner.mock.calls.find(
      ([command, args]) => command === "jj" && args[0] === "git" && args[1] === "init"
    );
    expect(initCall?.[1]).toEqual(["git", "init", "--colocate"]);
  });

  it("initializes without colocation when requested", async () => {
    let rootCalls = 0;
    const runner = vi.fn<Parameters<CommandRunner>, ReturnType<CommandRunner>>(
      async (command, args, _options) => {
        void _options;
        if (command === "jj" && args[0] === "root") {
          rootCalls += 1;
          return rootCalls === 1 ? makeResult("", 1) : makeResult("/repo\n");
        }
        if (command === "git" && args[0] === "rev-parse") {
          return makeResult("", 1);
        }
        if (command === "jj" && args[0] === "git" && args[1] === "init") {
          return makeResult();
        }
        throw new Error(`Unexpected command: ${command} ${args.join(" ")}`);
      }
    );

    const result = await init("/repo", { runner, colocate: false });

    expect(result.status).toBe("initialized");
    expect(result.colocated).toBe(false);

    const initCall = runner.mock.calls.find(
      ([command, args]) => command === "jj" && args[0] === "git" && args[1] === "init"
    );
    expect(initCall?.[1]).toEqual(["git", "init", "--no-colocate"]);
  });
});
