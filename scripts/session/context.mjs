#!/usr/bin/env node
// pnpm session:context [--json] — what a work session starts from (flow 13 of the
// framing): the current branch and how far it is behind main, the open pull requests,
// the open alerts and the state of the method review. The Claude Code session start hook prints it for Claude;
// Steve gets the same picture by hand.
//
// Alerts are the open issues labelled `deploy-failure` (opened by the deploy workflow
// when a production deployment fails) and the open Dependabot alerts.
//
// GitHub is read with `gh api` (REST), the GitHub CLI Steve is signed in to; in a
// cloud session it goes through the session's GitHub access. Without gh, or when a
// request fails, the section says so and the rest still shows. It never fails (exit
// code 0) and never waits more than a few seconds per request.
import { execFile, execFileSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  fingerprints,
  methodBrokenReferences,
  readState,
  report as methodReport,
  today,
} from "../method/review.mjs";

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

/** The label of the issues opened by a failed production deployment. */
export const ALERT_LABEL = "deploy-failure";

const TIMEOUT = 8_000;

/** "owner/repo" from a remote URL (GitHub, SSH, or a proxy path ending the same way). */
export function repoSlug(url) {
  const m = /[/:]([^/:]+)\/([^/]+?)(?:\.git)?\/?$/.exec(url?.trim() ?? "");
  return m ? `${m[1]}/${m[2]}` : undefined;
}

/** Calls `gh api <path>` and resolves with the parsed JSON. */
export function ghApi(path) {
  return new Promise((ok, fail) => {
    execFile(
      "gh",
      ["api", "-H", "Accept: application/vnd.github+json", path],
      { timeout: TIMEOUT, encoding: "utf8", maxBuffer: 8 * 1024 * 1024 },
      (error, stdout, stderr) => {
        if (error) {
          const reason =
            error.code === "ENOENT"
              ? "gh is not installed"
              : error.killed
                ? "no answer in time"
                : (stderr || error.message).trim().split("\n")[0];
          fail(new Error(reason));
        } else ok(JSON.parse(stdout || "null"));
      },
    );
  });
}

const settle = (promise) =>
  promise.then(
    (value) => ({ value }),
    (error) => ({ error: error.message }),
  );

/** Open pull requests, open deploy alerts and open Dependabot alerts of a repo. */
export async function github(slug, api = ghApi) {
  if (!slug) {
    const error = "no GitHub remote named origin";
    return { pulls: { error }, issues: { error }, dependabot: { error } };
  }
  const [pulls, issues, dependabot] = await Promise.all([
    settle(api(`repos/${slug}/pulls?state=open&per_page=100`)),
    settle(
      api(`repos/${slug}/issues?state=open&labels=${ALERT_LABEL}&per_page=100`),
    ),
    settle(api(`repos/${slug}/dependabot/alerts?state=open&per_page=100`)),
  ]);
  return {
    pulls: pulls.error
      ? pulls
      : {
          value: pulls.value.map((p) => ({
            number: p.number,
            title: p.title,
            branch: p.head?.ref,
            draft: Boolean(p.draft),
            url: p.html_url,
          })),
        },
    issues: issues.error
      ? issues
      : {
          value: issues.value
            .filter((i) => !i.pull_request)
            .map((i) => ({
              number: i.number,
              title: i.title,
              url: i.html_url,
            })),
        },
    dependabot: dependabot.error
      ? dependabot
      : {
          value: dependabot.value.map((a) => ({
            number: a.number,
            severity:
              a.security_advisory?.severity ??
              a.security_vulnerability?.severity,
            package: a.dependency?.package?.name,
            summary: a.security_advisory?.summary,
            url: a.html_url,
          })),
        },
  };
}

/** The branch every change is merged into, as the clone knows it. */
export const MAIN = "origin/main";

/**
 * The local part: branch, number of uncommitted changes, and how many commits of
 * `origin/main` the checkout does not have. A clone behind main runs older hooks,
 * skills and tools than the ones the method describes.
 *
 * `origin/main` is refreshed first, without waiting more than a few seconds and
 * without ever asking for a password; when the fetch fails (no network), the count
 * uses what the last fetch knew.
 */
export function local(root = ROOT) {
  const git = (args, options = {}) => {
    try {
      return execFileSync("git", args, {
        cwd: root,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
        ...options,
      }).trim();
    } catch {
      return undefined;
    }
  };
  const status = git(["status", "--porcelain"]) ?? "";
  const slug = repoSlug(git(["remote", "get-url", "origin"]));
  git(["fetch", "--quiet", "origin", "main"], {
    timeout: TIMEOUT,
    env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
  });
  const behind = Number.parseInt(
    git(["rev-list", "--count", `HEAD..${MAIN}`]) ?? "",
    10,
  );
  return {
    branch: git(["branch", "--show-current"]) || "(detached HEAD)",
    uncommitted: status ? status.split("\n").length : 0,
    behind: Number.isNaN(behind) ? undefined : behind,
    slug,
  };
}

/** The method review state, as `pnpm method:review --json` gives it. */
export function method(root = ROOT) {
  try {
    return methodReport({
      state: readState(root),
      now: fingerprints(root),
      date: today(),
      broken: methodBrokenReferences(root),
    });
  } catch (error) {
    return { error: error.message };
  }
}

/** The context as text. */
export function format({ local: l, github: g, method: m }) {
  const lines = [
    `Branch: ${l.branch}${l.uncommitted ? ` (${l.uncommitted} uncommitted change(s))` : ""}`,
  ];
  if (l.behind) {
    lines.push(
      `Behind ${MAIN} by ${l.behind} commit(s): the hooks, skills and tools of this checkout may be outdated. ${
        l.branch === "main" ? "Pull main" : `Rebase on ${MAIN}`
      } before working.`,
    );
  }
  const section = (title, part, line) => {
    if (part.error) return lines.push(`${title}: not read (${part.error}).`);
    if (!part.value.length) return lines.push(`${title}: none.`);
    lines.push(`${title} (${part.value.length}):`, ...part.value.map(line));
  };
  section(
    "Open pull requests",
    g.pulls,
    (p) =>
      `  #${p.number} ${p.title} [${p.branch}]${p.draft ? " (draft)" : ""}`,
  );
  section(
    `Deployment alerts (issues labelled ${ALERT_LABEL})`,
    g.issues,
    (i) => `  #${i.number} ${i.title} ${i.url}`,
  );
  section(
    "Dependabot alerts",
    g.dependabot,
    (a) =>
      `  ${a.severity ?? "unknown"}: ${a.package ?? "?"}: ${a.summary ?? ""} ${a.url}`,
  );
  if (m.error) lines.push(`Method review: not read (${m.error}).`);
  else if (m.due) {
    lines.push(
      `Method review due: ${m.reasons.join("; ")}. Details: pnpm method:review (skill method).`,
    );
  } else lines.push(`Method review: up to date (last on ${m.reviewed}).`);
  if (!m.error && m.broken.length) {
    lines.push(
      "Broken references in the method:",
      ...m.broken.map((b) => `  ${b}`),
    );
  }
  return lines.join("\n");
}

export async function collect(root = ROOT, api = ghApi) {
  const l = local(root);
  return { local: l, github: await github(l.slug, api), method: method(root) };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const context = await collect();
  console.log(
    process.argv.includes("--json")
      ? JSON.stringify(context, null, 2)
      : format(context),
  );
}
