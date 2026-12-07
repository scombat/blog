import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ALERT_LABEL, format, github, local, repoSlug } from "./context.mjs";

test("repo slug from the usual remote URLs", () => {
  assert.equal(repoSlug("https://github.com/scombat/blog"), "scombat/blog");
  assert.equal(repoSlug("https://github.com/scombat/blog.git"), "scombat/blog");
  assert.equal(repoSlug("git@github.com:scombat/blog.git"), "scombat/blog");
  assert.equal(
    repoSlug("http://proxy@127.0.0.1:1234/git/scombat/blog\n"),
    "scombat/blog",
  );
  assert.equal(repoSlug(undefined), undefined);
});

const fakeApi = (answers) => async (path) => {
  for (const [prefix, value] of Object.entries(answers)) {
    if (path.includes(prefix)) {
      if (value instanceof Error) throw value;
      return value;
    }
  }
  throw new Error(`unexpected ${path}`);
};

test("github reads pull requests, deploy alerts and Dependabot alerts", async () => {
  const seen = [];
  const api = fakeApi({
    "/pulls?": [
      {
        number: 25,
        title: "feat(claude): add the method review",
        head: { ref: "feat/method" },
        draft: true,
        html_url: "https://github.com/o/r/pull/25",
      },
    ],
    "/issues?": [
      { number: 30, title: "Production deployment failed", html_url: "u30" },
      { number: 31, title: "a PR", pull_request: {}, html_url: "u31" },
    ],
    "/dependabot/": [
      {
        number: 2,
        security_advisory: { severity: "low", summary: "KaTeX issue" },
        dependency: { package: { name: "katex" } },
        html_url: "u2",
      },
    ],
  });
  const g = await github("o/r", (path) => {
    seen.push(path);
    return api(path);
  });
  assert.ok(seen.some((p) => p.includes(`labels=${ALERT_LABEL}`)));
  assert.deepEqual(g.pulls.value, [
    {
      number: 25,
      title: "feat(claude): add the method review",
      branch: "feat/method",
      draft: true,
      url: "https://github.com/o/r/pull/25",
    },
  ]);
  assert.deepEqual(
    g.issues.value.map((i) => i.number),
    [30],
    "pull requests are not alerts",
  );
  assert.equal(g.dependabot.value[0]?.package, "katex");
});

test("a failed request leaves the other sections", async () => {
  const g = await github(
    "o/r",
    fakeApi({
      "/pulls?": [],
      "/issues?": [],
      "/dependabot/": new Error("HTTP 403: Resource not accessible"),
    }),
  );
  assert.deepEqual(g.pulls.value, []);
  assert.equal(g.dependabot.error, "HTTP 403: Resource not accessible");
});

test("no GitHub remote: every section says why", async () => {
  const g = await github(undefined);
  assert.match(g.pulls.error ?? "", /no GitHub remote/);
  assert.match(g.dependabot.error ?? "", /no GitHub remote/);
});

const base = {
  local: { branch: "main", uncommitted: 0 },
  github: {
    pulls: { value: [] },
    issues: { value: [] },
    dependabot: { value: [] },
  },
  method: { due: false, reviewed: "2026-12-06", reasons: [], broken: [] },
};

test("local: a checkout behind origin/main says by how many commits", (t) => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "session-context-")));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const git = (cwd, ...args) =>
    execFileSync(
      "git",
      [
        "-c",
        "user.name=Test",
        "-c",
        "user.email=test@example.com",
        "-c",
        "commit.gpgsign=false",
        ...args,
      ],
      { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
    );
  const origin = join(dir, "origin");
  const clone = join(dir, "clone");
  git(dir, "init", "--quiet", "--initial-branch=main", origin);
  git(origin, "commit", "--quiet", "--allow-empty", "-m", "first");
  git(dir, "clone", "--quiet", origin, clone);
  assert.equal(local(clone).behind, 0);

  // Two commits land on main after the clone: the fetch is part of the reading.
  git(origin, "commit", "--quiet", "--allow-empty", "-m", "second");
  git(origin, "commit", "--quiet", "--allow-empty", "-m", "third");
  assert.equal(local(clone).behind, 2);

  // A work branch cut from the old main is behind as well.
  git(clone, "switch", "--quiet", "-c", "feat/x");
  git(clone, "commit", "--quiet", "--allow-empty", "-m", "work");
  assert.deepEqual(
    { branch: local(clone).branch, behind: local(clone).behind },
    { branch: "feat/x", behind: 2 },
  );

  // The origin is gone (no network): the count uses the last fetch, no failure.
  rmSync(origin, { recursive: true, force: true });
  assert.equal(local(clone).behind, 2);
});

test("local: no origin, no count", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "session-context-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  execFileSync("git", ["init", "--quiet", "--initial-branch=main", dir]);
  assert.equal(local(dir).behind, undefined);
});

test("format: a checkout behind main says what to do", () => {
  const on = (branch) =>
    format({ ...base, local: { branch, uncommitted: 0, behind: 3 } });
  assert.match(
    on("main"),
    /^Behind origin\/main by 3 commit\(s\): the hooks, skills and tools of this checkout may be outdated\. Pull main before working\.$/m,
  );
  assert.match(on("feat/x"), /Rebase on origin\/main before working\.$/m);
  assert.doesNotMatch(
    format({ ...base, local: { branch: "main", uncommitted: 0, behind: 0 } }),
    /Behind/,
  );
});

test("format: a quiet start", () => {
  assert.equal(
    format(base),
    [
      "Branch: main",
      "Open pull requests: none.",
      `Deployment alerts (issues labelled ${ALERT_LABEL}): none.`,
      "Dependabot alerts: none.",
      "Method review: up to date (last on 2026-12-06).",
    ].join("\n"),
  );
});

test("format: pull requests, alerts, errors and a review due", () => {
  const text = format({
    local: { branch: "feat/x", uncommitted: 3 },
    github: {
      pulls: {
        value: [
          { number: 25, title: "feat: x", branch: "feat/x", draft: true },
        ],
      },
      issues: {
        value: [
          { number: 30, title: "Production deployment failed", url: "u30" },
        ],
      },
      dependabot: { error: "gh is not installed" },
    },
    method: {
      due: true,
      reasons: ["2 method file(s) changed since"],
      broken: ["CLAUDE.md: pnpm old: no such task in package.json"],
    },
  });
  assert.match(text, /^Branch: feat\/x \(3 uncommitted change\(s\)\)$/m);
  assert.match(text, /^ {2}#25 feat: x \[feat\/x\] \(draft\)$/m);
  assert.match(text, /^ {2}#30 Production deployment failed u30$/m);
  assert.match(
    text,
    /^Dependabot alerts: not read \(gh is not installed\)\.$/m,
  );
  assert.match(
    text,
    /^Method review due: 2 method file\(s\) changed since\. Details: pnpm method:review \(skill method\)\.$/m,
  );
  assert.match(text, /^ {2}CLAUDE\.md: pnpm old: no such task/m);
});

test("the alert label is the one the deploy workflow sets", () => {
  const alert = readFileSync(
    new URL("../deploy/alert.mjs", import.meta.url),
    "utf8",
  );
  assert.match(alert, new RegExp(`const LABEL = "${ALERT_LABEL}";`));
});
