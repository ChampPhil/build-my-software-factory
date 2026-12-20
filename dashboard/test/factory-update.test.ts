import { describe, expect, it } from "vitest";
import { findFactoryUpdate } from "../lib/factory-update";
import type { PullSummary } from "../lib/github";

const pull = (over: Partial<PullSummary> & { number: number }): PullSummary => ({
  title: "Update the factory to 1.0.3", draft: false, html_url: `https://github.com/o/r/pull/${over.number}`,
  created_at: "2026-12-20T15:00:00Z", updated_at: "2026-12-20T15:00:00Z", user: null, labels: [],
  head: { ref: "factory/update", sha: "abc" }, ...over,
});
const NOW = Date.parse("2026-12-20T18:30:00Z");

describe("a waiting factory upgrade", () => {
  it("is found by its branch and title, with the version and how long it has waited", () => {
    expect(findFactoryUpdate([pull({ number: 259 })], NOW)).toEqual({ number: 259, url: "https://github.com/o/r/pull/259", version: "1.0.3", waitingHours: 3 });
  });
  it("is not confused with other pull requests or the workflow-files update", () => {
    expect(findFactoryUpdate([
      pull({ number: 1, head: { ref: "feature/x", sha: "a" } }),
      pull({ number: 2, title: "Update the factory's workflows to 1.0.3" }),
      pull({ number: 3, draft: true }),
    ], NOW)).toBeNull();
  });
  it("picks the newest when there are several", () => {
    expect(findFactoryUpdate([pull({ number: 5, created_at: "2026-12-18T00:00:00Z", title: "Update the factory to 1.0.1" }), pull({ number: 6 })], NOW)?.number).toBe(6);
  });
});
