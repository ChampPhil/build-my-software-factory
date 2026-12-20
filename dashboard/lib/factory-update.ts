import type { PullSummary } from "@/lib/github";

/**
 * The factory's own upgrade, waiting as a pull request.
 *
 * The factory checks for a newer version every day and, when there is one, opens a pull request
 * on the branch `factory/update` titled "Update the factory to <version>". It merges that itself
 * once its checks pass. Until then nothing on the dashboard said a new version was on its way, so
 * a person only found out by looking through the pull requests on GitHub.
 */

export interface OpenFactoryUpdate {
  readonly number: number;
  readonly url: string;
  readonly version: string;
  /** Whole hours the pull request has been open. */
  readonly waitingHours: number;
}

const TITLE = /^Update the factory to (\d+\.\d+\.\d+\S*)$/;

/** The open factory upgrade, newest first if there are several, or null when there is none. */
export function findFactoryUpdate(pulls: readonly PullSummary[], now: number = Date.now()): OpenFactoryUpdate | null {
  const mine = pulls
    .filter((p) => p.head.ref === "factory/update" && !p.draft && TITLE.test(p.title))
    .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))[0];
  if (mine === undefined) return null;
  const version = TITLE.exec(mine.title)?.[1] ?? "";
  return { number: mine.number, url: mine.html_url, version, waitingHours: Math.max(0, Math.floor((now - Date.parse(mine.created_at)) / 3_600_000)) };
}
