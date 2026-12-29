// Checks on the GitHub workflows: pnpm test:scripts
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";

const dir = new URL("../.github/workflows/", import.meta.url);
const workflows = readdirSync(dir).filter((f) => /\.ya?ml$/.test(f));
const tasks = Object.keys(
  JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"))
    .scripts,
);

// pnpm commands that shadow a package.json script of the same name:
// `pnpm ci` is a clean install, not the `ci` task (incident of 2026-12-06:
// CI ran no check at all until then).
const builtins = [
  "ci",
  "install",
  "add",
  "update",
  "remove",
  "link",
  "publish",
  "pack",
  "audit",
  "outdated",
];

for (const file of workflows) {
  test(`${file}: repo tasks are called with pnpm run`, () => {
    // Comments may mention the wrong form on purpose: only check commands.
    const text = readFileSync(new URL(file, dir), "utf8")
      .split("\n")
      .map((line) => line.replace(/(^|\s)#.*$/, ""))
      .join("\n");
    for (const match of text.matchAll(/\bpnpm\s+([a-z][\w:-]*)/g)) {
      const name = match[1];
      if (builtins.includes(name) && tasks.includes(name)) {
        assert.fail(
          `${file}: "pnpm ${name}" runs pnpm's own command, not the task: use "pnpm run ${name}"`,
        );
      }
    }
  });
}

// A fixed PR title must be re-checked without a new push (PR 13: the
// pr-title check stayed red after the title was corrected).
test("pr-title re-runs when a PR title is edited", () => {
  const text = readFileSync(new URL("pr-title.yml", dir), "utf8");
  assert.match(text, /types:\s*\[[^\]]*\bedited\b[^\]]*\]/);
  assert.match(text, /^  pr-title:$/m);
});

// Incident of 2026-12-06: the browser install failed on a package source that was out
// of reach for a moment. The task retries; a workflow that calls Playwright directly
// would lose that.
test("workflows install the browsers through the task that retries", () => {
  const scripts = JSON.parse(
    readFileSync(new URL("../package.json", import.meta.url), "utf8"),
  ).scripts;
  assert.equal(
    scripts["browsers:install"],
    "node scripts/browsers-install.mjs",
  );
  for (const file of workflows) {
    const text = readFileSync(new URL(file, dir), "utf8");
    assert.doesNotMatch(
      text,
      /playwright\s+install/,
      `${file}: use "pnpm browsers:install"`,
    );
  }
  assert.match(
    readFileSync(new URL("ci.yml", dir), "utf8"),
    /run: pnpm browsers:install/,
  );
});

for (const file of workflows) {
  // A tag can be moved to other code; a commit cannot. The comment keeps the version
  // readable, and Renovate (helpers:pinGitHubActionDigests) updates both.
  test(`${file}: actions are pinned to a commit`, () => {
    const text = readFileSync(new URL(file, dir), "utf8");
    for (const [, use] of text.matchAll(/^\s*-?\s*uses:\s*(.+)$/gm)) {
      assert.match(
        use,
        /^[\w.-]+\/[\w./-]+@[0-9a-f]{40} # v\d+\.\d+\.\d+$/,
        `${file}: "${use}" must be <action>@<commit> # vX.Y.Z`,
      );
    }
  });

  // A secret in the env of a job is given to every step of the job, third-party
  // actions and package install scripts included. It belongs to the steps that use it.
  test(`${file}: secrets are given to steps, not to whole jobs`, () => {
    const text = readFileSync(new URL(file, dir), "utf8");
    for (const line of text.split("\n")) {
      if (!/\$\{\{\s*secrets\./.test(line)) continue;
      const indent = line.length - line.trimStart().length;
      assert.ok(
        indent >= 10,
        `${file}: "${line.trim()}" is set above the step level`,
      );
    }
  });
}

// On a PR written with the workflow's own token, the workflow runs wait for an
// approval and never start, so the required checks never ran on the release PR and
// it could not be merged (PR 39, open from 2026-12-12 to 2026-12-29). Release Please
// writes it with the token of a GitHub App.
test("release-please writes its PR with the token of the release App", () => {
  const text = readFileSync(new URL("release-please.yml", dir), "utf8");
  assert.match(text, /id: app\n\s+if: vars\.RELEASE_APP_CLIENT_ID != ''/);
  assert.match(text, /uses: actions\/create-github-app-token@/);
  assert.match(
    text,
    /token: \$\{\{ steps\.app\.outputs\.token \|\| github\.token \}\}/,
  );
});

// The build CI uploads is the one deployed after the merge. It must be checked against
// the published content before the upload (incident of 2026-12-19: a build that lost
// twelve pages was deployed).
test("the ci task checks the built pages after the build", () => {
  const ci = JSON.parse(
    readFileSync(new URL("../package.json", import.meta.url), "utf8"),
  ).scripts.ci;
  assert.match(ci, /turbo run [^&]*\bbuild\b[^&]*&& pnpm check:build\b/);
});

// `astro check` and `astro build` write the same content store
// (apps/site/node_modules/.astro/data-store.json). Run together, one can read a store the
// other is rewriting: the build then loses pieces without an error (incident of
// 2026-12-19), or the check fails on the rename of the temporary file.
test("the site build waits for the site typecheck", () => {
  const turbo = JSON.parse(
    readFileSync(new URL("../turbo.json", import.meta.url), "utf8"),
  ).tasks;
  assert.ok(turbo["@blog/site#build"].dependsOn.includes("typecheck"));
  assert.deepEqual(turbo["@blog/site#build"].outputs, turbo.build.outputs);
});
