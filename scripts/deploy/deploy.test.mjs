// Unit tests of the deployment logic: pnpm test:scripts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { CANARY, decide } from "./canary.mjs";
import { buildPassed, candidateRuns, mergedPull } from "./find-artifact.mjs";
import { previewWorkspace, retryOnConflict } from "./hcp.mjs";
import { byVersion } from "./metrics.mjs";
import {
  evaluate,
  isPublicSite,
  onlyStaleVersion,
  publicSmoke,
  requestHeaders,
  smokeAfterDeploy,
} from "./smoke.mjs";
import {
  latestDeployment,
  parseOutputFile,
  uploadedVersionId,
} from "./wrangler.mjs";

const ok = (requests, errors = 0) => ({ requests, errors });

describe("canary decision", () => {
  it("promotes a healthy version", () => {
    assert.equal(
      decide({
        smokeFailures: [],
        candidate: ok(400, 1),
        current: ok(4000, 10),
      }).promote,
      true,
    );
  });
  it("rolls back when the smoke checks fail", () => {
    const verdict = decide({
      smokeFailures: ["/: status 500"],
      candidate: ok(400),
      current: ok(400),
    });
    assert.equal(verdict.promote, false);
    assert.match(verdict.reason, /smoke/);
  });
  it("rolls back above 1 % of 5xx", () => {
    assert.equal(
      decide({ smokeFailures: [], candidate: ok(1000, 11), current: null })
        .promote,
      false,
    );
    assert.equal(
      decide({ smokeFailures: [], candidate: ok(1000, 10), current: null })
        .promote,
      true,
    );
  });
  it("rolls back above twice the current version's rate", () => {
    assert.equal(
      decide({
        smokeFailures: [],
        candidate: ok(1000, 5),
        current: ok(1000, 2),
      }).promote,
      false,
    );
    assert.equal(
      decide({
        smokeFailures: [],
        candidate: ok(1000, 4),
        current: ok(1000, 2),
      }).promote,
      true,
    );
  });
  it("tolerates errors when the current version has the same rate", () => {
    assert.equal(
      decide({
        smokeFailures: [],
        candidate: ok(1000, 3),
        current: ok(1000, 3),
      }).promote,
      true,
    );
  });
  it("does not promote a version that received no traffic", () => {
    assert.equal(
      decide({ smokeFailures: [], candidate: ok(0), current: ok(100) }).promote,
      false,
    );
  });
  it("keeps the validated thresholds", () => {
    assert.deepEqual(
      { ...CANARY },
      {
        percentage: 10,
        durationMs: 600000,
        intervalMs: 30000,
        maxErrorRate: 0.01,
        maxRatioToCurrent: 2,
      },
    );
  });
});

describe("smoke checks", () => {
  const check = { path: "/", status: 200, contains: '<html lang="fr"' };
  it("passes a matching response", () => {
    assert.deepEqual(
      evaluate(
        check,
        { status: 200, body: '<html lang="fr">', version: "abc" },
        "abc",
      ),
      [],
    );
  });
  it("reports status, content and version mismatches", () => {
    const failures = evaluate(
      check,
      { status: 500, body: "", version: "old" },
      "abc",
    );
    assert.equal(failures.length, 3);
  });
  it("sends Access and version override headers only when configured", () => {
    assert.deepEqual(Object.keys(requestHeaders({})), ["User-Agent"]);
    const headers = requestHeaders({
      ACCESS_CLIENT_ID: "id",
      ACCESS_CLIENT_SECRET: "secret",
      WORKER_NAME: "blog",
      VERSION_ID: "v1",
    });
    assert.equal(headers["CF-Access-Client-Id"], "id");
    assert.equal(headers["Cloudflare-Workers-Version-Overrides"], 'blog="v1"');
  });
});

// Incident of 2026-12-07: every deployment was green while stevecombat.fr sent
// visitors to the Cloudflare Access login. The checks all went through the CI
// service token.
describe("public checks", () => {
  const env = {
    SITE_URL: "https://stevecombat.fr",
    ACCESS_CLIENT_ID: "id",
    ACCESS_CLIENT_SECRET: "secret",
    WORKER_NAME: "blog",
    VERSION_ID: "v1",
    EXPECT_VERSION: "abc",
  };
  const noWait = { sleep: async () => {} };

  it("only the site's own domain is public", () => {
    assert.equal(isPublicSite("https://stevecombat.fr"), true);
    assert.equal(isPublicSite("https://blog.steve.workers.dev"), false);
    assert.equal(isPublicSite("https://blog-pr-12.steve.workers.dev/"), false);
  });

  it("asks as a visitor: no Access credentials, no version override", async () => {
    const seen = [];
    const failures = await publicSmoke(env, {
      ...noWait,
      run: async (e) => {
        seen.push(requestHeaders(e));
        return [];
      },
    });
    assert.deepEqual(failures, []);
    assert.deepEqual(seen.map(Object.keys), [["User-Agent"]]);
  });

  it("fails when the site sends visitors to a login page", async () => {
    let runs = 0;
    const failures = await publicSmoke(env, {
      ...noWait,
      attempts: 3,
      run: async () => {
        runs++;
        return ["https://stevecombat.fr/: status 302, expected 200"];
      },
    });
    assert.equal(runs, 3);
    assert.match(failures[0], /status 302/);
  });

  it("waits for an Access change to reach the edge", async () => {
    const answers = [["/: status 302, expected 200"], []];
    const failures = await publicSmoke(env, {
      ...noWait,
      run: async () => answers.shift(),
    });
    assert.deepEqual(failures, []);
  });

  it("the production release runs them after the deployment", () => {
    const release = readFileSync(
      new URL("release.mjs", import.meta.url),
      "utf8",
    );
    assert.match(
      release,
      /await production\(env\);\s+await requirePublic\(env\);/,
    );
  });
});

describe("wrangler output", () => {
  it("reads the uploaded version id", () => {
    const entries = parseOutputFile(
      '{"type":"wrangler-session"}\n{"type":"version-upload","version_id":"v42"}\n',
    );
    assert.equal(uploadedVersionId(entries), "v42");
  });
  it("fails when no version was uploaded", () => {
    assert.throws(() => uploadedVersionId([]));
  });
  it("reads the versions of the latest deployment", () => {
    const deployments = [
      {
        created_on: "2026-12-01T10:00:00Z",
        versions: [{ version_id: "old", percentage: 100 }],
      },
      {
        created_on: "2026-12-02T10:00:00Z",
        versions: [
          { version_id: "a", percentage: 90 },
          { version_id: "b", percentage: 10 },
        ],
      },
    ];
    assert.deepEqual(latestDeployment(deployments), [
      { id: "a", percentage: 90 },
      { id: "b", percentage: 10 },
    ]);
    assert.deepEqual(latestDeployment([]), []);
  });
});

describe("metrics", () => {
  it("sums rows by version", () => {
    const tallies = byVersion([
      { sum: { requests: 10, errors: 1 }, dimensions: { scriptVersion: "a" } },
      { sum: { requests: 5, errors: 0 }, dimensions: { scriptVersion: "a" } },
      { sum: { requests: 7, errors: 2 }, dimensions: { scriptVersion: "b" } },
    ]);
    assert.deepEqual(tallies.get("a"), { requests: 15, errors: 1 });
    assert.deepEqual(tallies.get("b"), { requests: 7, errors: 2 });
  });
});

describe("artifact lookup", () => {
  it("finds the PR merged as this commit", () => {
    const pulls = [
      { number: 1, merged_at: null, merge_commit_sha: "x" },
      { number: 2, merged_at: "2026-12-06", merge_commit_sha: "x" },
    ];
    assert.equal(mergedPull(pulls, "x").number, 2);
    assert.equal(mergedPull(pulls, "y"), null);
  });
  it("lists the PR runs of the head, newest first", () => {
    const runs = [
      { id: 1, run_number: 1, head_sha: "h", event: "pull_request" },
      { id: 2, run_number: 2, head_sha: "h", event: "pull_request" },
      { id: 4, run_number: 4, head_sha: "h", event: "push" },
      { id: 5, run_number: 5, head_sha: "other", event: "pull_request" },
    ];
    assert.deepEqual(
      candidateRuns(runs, "h").map((r) => r.id),
      [2, 1],
    );
  });

  // Incident of 2026-12-06 (PR 14): auto-merge fired when the required ci job
  // passed while the preview job of the same run was still running, and the
  // deploy refused the run because it was not finished.
  it("accepts a run whose build job passed while another job still runs", () => {
    const jobs = [
      { name: "ci", status: "completed", conclusion: "success" },
      { name: "preview", status: "in_progress", conclusion: null },
    ];
    assert.equal(buildPassed(jobs), true);
  });

  it("refuses a run whose build job failed or has not finished", () => {
    assert.equal(
      buildPassed([{ name: "ci", status: "completed", conclusion: "failure" }]),
      false,
    );
    assert.equal(
      buildPassed([{ name: "ci", status: "in_progress", conclusion: null }]),
      false,
    );
    assert.equal(buildPassed([]), false);
  });
});

describe("preview workspaces", () => {
  // Incident of 2026-12-06 (PR 14): safe-delete answered 409 right after the
  // destroy and the empty workspace was left behind.
  it("retries a workspace action while HCP Terraform answers 409", async () => {
    let calls = 0;
    const result = await retryOnConflict(
      async () => {
        calls++;
        if (calls < 3) throw Object.assign(new Error("busy"), { status: 409 });
        return "deleted";
      },
      { sleep: async () => {} },
    );
    assert.equal(result, "deleted");
    assert.equal(calls, 3);
  });

  it("does not retry other errors, and gives up after the last attempt", async () => {
    let calls = 0;
    const fail = (status) => async () => {
      calls++;
      throw Object.assign(new Error("x"), { status });
    };
    await assert.rejects(retryOnConflict(fail(500), { sleep: async () => {} }));
    assert.equal(calls, 1);
    calls = 0;
    await assert.rejects(
      retryOnConflict(fail(409), { attempts: 3, sleep: async () => {} }),
    );
    assert.equal(calls, 3);
  });

  it("names the workspace after the PR", () => {
    assert.equal(previewWorkspace(12), "blog-pr-12");
  });
  it("rejects anything that is not a PR number", () => {
    for (const bad of ["0", "-1", "12; rm", "", "1.5"])
      assert.throws(() => previewWorkspace(bad));
  });
});

describe("smoke checks after a deployment change", () => {
  const stale = "https://x/: served by version old, expected new";
  const noSleep = { sleep: async () => {} };

  it("recognises failures that only show an old version answering", () => {
    assert.equal(onlyStaleVersion([stale]), true);
    assert.equal(
      onlyStaleVersion([stale, "https://x/: status 500, expected 200"]),
      false,
    );
    assert.equal(onlyStaleVersion([]), false);
  });

  // Incident of 2026-12-06 (PR 17): the first canary on stevecombat.fr was
  // rolled back because the smoke check ran before the new split had
  // propagated and the old version answered the pinned request.
  it("retries while the old version still answers, then passes", async () => {
    let calls = 0;
    const run = async () => (++calls < 3 ? [stale] : []);
    assert.deepEqual(await smokeAfterDeploy({}, { ...noSleep, run }), []);
    assert.equal(calls, 3);
  });

  it("returns other failures at once and gives up after the last attempt", async () => {
    let calls = 0;
    const broken = async () => (
      calls++,
      ["https://x/: status 500, expected 200"]
    );
    assert.equal(
      (await smokeAfterDeploy({}, { ...noSleep, run: broken })).length,
      1,
    );
    assert.equal(calls, 1);
    calls = 0;
    const stuck = async () => (calls++, [stale]);
    await smokeAfterDeploy({}, { ...noSleep, run: stuck, attempts: 4 });
    assert.equal(calls, 4);
  });
});
