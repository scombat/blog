#!/usr/bin/env node
// pnpm browsers:install — installs Chromium and its system packages with Playwright
// (Mermaid rendering at build time, end-to-end tests).
//
// `playwright install --with-deps` runs `apt-get update` on every package source of
// the machine. On a CI runner one of them can be out of reach for a moment (incident
// of 2026-12-06: packages.microsoft.com, CI red on main right after a merge). The
// install is tried again after a pause instead of failing the whole CI.
import { spawnSync } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";

/** Pause before each new attempt, in seconds: three attempts in all. */
export const PAUSES_SECONDS = [15, 45];

/**
 * Runs `attempt` until it returns 0: once, then once more after each pause.
 * Returns 0, or the exit status of the last attempt.
 * @param {(n: number) => number | Promise<number>} attempt gets the attempt number, from 1
 */
export async function withRetries(
  attempt,
  {
    pauses = PAUSES_SECONDS,
    wait = (seconds) => sleep(seconds * 1000),
    log = console.error,
  } = {},
) {
  for (let i = 0; ; i++) {
    const status = await attempt(i + 1);
    if (status === 0) return 0;
    if (i >= pauses.length) {
      log(`browsers:install: failed ${i + 1} time(s), giving up.`);
      return status;
    }
    log(
      `browsers:install: attempt ${i + 1} failed (exit ${status}), new attempt in ${pauses[i]} s.`,
    );
    await wait(pauses[i]);
  }
}

function install() {
  const result = spawnSync(
    "pnpm",
    [
      "--filter",
      "@blog/site",
      "exec",
      "playwright",
      "install",
      "--with-deps",
      "chromium",
    ],
    { stdio: "inherit" },
  );
  if (result.error) throw result.error;
  return result.status ?? 1;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  process.exit(await withRetries(install));
}
