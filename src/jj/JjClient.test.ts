import { describe, expect, it, vi } from "vitest";
import { JjClient, type JjClientOptions } from "./JjClient.js";
import type { Commit, JjExecResult } from "./types.js";

const makeResult = (stdout = "", exitCode = 0, stderr = ""): JjExecResult => ({
  stdout,
  stderr,
  exitCode
});

type JjRunner = NonNullable<JjClientOptions["runner"]>;

describe("JjClient", () => {
  it("reports conflicts when the working copy is conflicted", async () => {
    const runner = vi.fn<Parameters<JjRunner>, ReturnType<JjRunner>>(
      async (args, _options) => {
        void _options;
      if (args[0] === "log") {
        return makeResult("true\n");
      }
      throw new Error(`Unexpected command: ${args.join(" ")}`);
      }
    );

    const client = new JjClient("/repo", { runner });
    await expect(client.status()).resolves.toBe("conflicts");
    expect(runner).toHaveBeenCalledTimes(1);
  });

  it("reports dirty when there are working copy changes", async () => {
    const runner = vi.fn<Parameters<JjRunner>, ReturnType<JjRunner>>(
      async (args, _options) => {
        void _options;
      if (args[0] === "log") {
        return makeResult("false\n");
      }
      if (args[0] === "diff") {
        return makeResult("src/index.ts\n");
      }
      throw new Error(`Unexpected command: ${args.join(" ")}`);
      }
    );

    const client = new JjClient("/repo", { runner });
    await expect(client.status()).resolves.toBe("dirty");
  });

  it("reports clean when there are no changes", async () => {
    const runner = vi.fn<Parameters<JjRunner>, ReturnType<JjRunner>>(
      async (args, _options) => {
        void _options;
      if (args[0] === "log") {
        return makeResult("false\n");
      }
      if (args[0] === "diff") {
        return makeResult("\n");
      }
      throw new Error(`Unexpected command: ${args.join(" ")}`);
      }
    );

    const client = new JjClient("/repo", { runner });
    await expect(client.status()).resolves.toBe("clean");
  });

  it("parses log output into commit objects", async () => {
    const commitJson = {
      commit_id: "189d293",
      change_id: "uuwnmxsn",
      parents: ["0000000"],
      description: "Initial commit\n",
      author: {
        name: "Alice",
        email: "alice@example.com",
        timestamp: "2026-02-03T13:07:25-05:00"
      },
      committer: {
        name: "Alice",
        email: "alice@example.com",
        timestamp: "2026-02-03T13:07:36-05:00"
      }
    };

    const runner = vi.fn<Parameters<JjRunner>, ReturnType<JjRunner>>(async () =>
      makeResult(`${JSON.stringify(commitJson)}\n`)
    );
    const client = new JjClient("/repo", { runner });

    const commits = await client.log(1);
    const expected: Commit[] = [
      {
        commitId: "189d293",
        changeId: "uuwnmxsn",
        parents: ["0000000"],
        description: "Initial commit",
        author: {
          name: "Alice",
          email: "alice@example.com",
          timestamp: "2026-02-03T13:07:25-05:00"
        },
        committer: {
          name: "Alice",
          email: "alice@example.com",
          timestamp: "2026-02-03T13:07:36-05:00"
        }
      }
    ];

    expect(commits).toEqual(expected);
    expect(runner.mock.calls[0][0]).toEqual([
      "log",
      "-T",
      'json(self) ++ "\\n"',
      "--no-graph",
      "-n",
      "1"
    ]);
  });

  it("parses diff output into file diffs", async () => {
    const runner = vi.fn<Parameters<JjRunner>, ReturnType<JjRunner>>(async () =>
      makeResult("a.txt\tadded\nb.txt\tmodified\nc.txt\tweird\n")
    );

    const client = new JjClient("/repo", { runner });
    await expect(client.diff()).resolves.toEqual([
      { path: "a.txt", status: "added" },
      { path: "b.txt", status: "modified" },
      { path: "c.txt", status: "unknown" }
    ]);
  });

  it("commits and returns the new commit metadata", async () => {
    const commitJson = {
      commit_id: "abcd1234",
      change_id: "zzzz9999",
      parents: ["0000000"],
      description: "Message\n",
      author: {
        name: "",
        email: "",
        timestamp: "2026-02-03T13:07:25-05:00"
      },
      committer: {
        name: "",
        email: "",
        timestamp: "2026-02-03T13:07:36-05:00"
      }
    };

    const runner = vi.fn<Parameters<JjRunner>, ReturnType<JjRunner>>(
      async (args, _options) => {
        void _options;
      if (args[0] === "commit") {
        return makeResult();
      }
      if (args[0] === "log") {
        return makeResult(`${JSON.stringify(commitJson)}\n`);
      }
      throw new Error(`Unexpected command: ${args.join(" ")}`);
      }
    );

    const client = new JjClient("/repo", { runner });
    const result = await client.commit("Message");

    expect(result.commit.commitId).toBe("abcd1234");
    expect(runner.mock.calls[0][0]).toEqual(["commit", "-m", "Message"]);
  });

  it("checks if a directory is a jj repo", async () => {
    const runner = vi.fn<Parameters<JjRunner>, ReturnType<JjRunner>>(async () =>
      makeResult("", 0)
    );
    const client = new JjClient("/repo", { runner });
    await expect(client.isJjRepo()).resolves.toBe(true);

    const failureRunner = vi.fn<Parameters<JjRunner>, ReturnType<JjRunner>>(
      async () => makeResult("", 1)
    );
    const otherClient = new JjClient("/repo", { runner: failureRunner });
    await expect(otherClient.isJjRepo()).resolves.toBe(false);
  });
});
