import { describe, expect, it } from "vitest";
import { mergeOpenUpgrade } from "../src/commands/upgrade.js";
import type { GitHub } from "../src/lib/github.js";

/** A fake GitHub holding one open upgrade pull request with the given check results. */
function fake(checks: { name: string; status: string; conclusion: string | null }[]): { gh: GitHub; sent: string[] } {
  const sent: string[] = [];
  const gh = {
    repo: "o/r",
    get: async (path: string) => (path.includes("check-runs") ? { check_runs: checks } : [{ number: 7, base: { ref: "main" }, head: { sha: "abc" } }]),
    send: async (method: string, path: string) => { sent.push(`${method} ${path}`); return {}; },
  } as unknown as GitHub;
  return { gh, sent };
}

describe("a factory upgrade installs as soon as its checks pass", () => {
  it("merges when every check passed, and removes its branch", async () => {
    const { gh, sent } = fake([{ name: "Factory-Clear", status: "completed", conclusion: "success" }, { name: "policy", status: "completed", conclusion: "success" }]);
    expect(await mergeOpenUpgrade(gh, "main")).toBe("merged upgrade pull request #7");
    expect(sent[0]).toBe("PUT repos/o/r/pulls/7/merge");
  });
  it("waits while a check is still running", async () => {
    const { gh, sent } = fake([{ name: "Factory-Clear", status: "in_progress", conclusion: null }]);
    expect(await mergeOpenUpgrade(gh, "main")).toMatch(/still being checked/);
    expect(sent).toEqual([]);
  });
  it("leaves a failing one for a person", async () => {
    const { gh, sent } = fake([{ name: "Factory-Clear", status: "completed", conclusion: "failure" }]);
    expect(await mergeOpenUpgrade(gh, "main")).toMatch(/failing check/);
    expect(sent).toEqual([]);
  });
});

describe("after an upgrade merges in a run, the run does not use the old version number", () => {
  const fileOf = (text: string) => ({ content: Buffer.from(text).toString("base64"), encoding: "base64" });
  const gh = { repo: "o/r", get: async () => fileOf("1.0.4 33984589cdbe\n") } as unknown as GitHub;
  it("asks the default branch for the version when this run merged an upgrade", async () => {
    const { installedAfterMerge } = await import("../src/commands/upgrade.js");
    expect(await installedAfterMerge(gh, "main", "1.0.3 aaaaaaaaaaaa", "merged upgrade pull request #7")).toBe("1.0.4 33984589cdbe");
  });
  it("keeps the checkout's number when nothing merged, and when the branch cannot answer", async () => {
    const { installedAfterMerge } = await import("../src/commands/upgrade.js");
    expect(await installedAfterMerge(gh, "main", "1.0.3 aaaaaaaaaaaa", null)).toBe("1.0.3 aaaaaaaaaaaa");
    const broken = { repo: "o/r", get: async () => { throw new Error("down"); } } as unknown as GitHub;
    expect(await installedAfterMerge(broken, "main", "1.0.3 aaaaaaaaaaaa", "merged upgrade pull request #7")).toBe("1.0.3 aaaaaaaaaaaa");
  });
});
