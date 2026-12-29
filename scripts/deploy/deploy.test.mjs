// Unit tests of the deployment logic: pnpm test:scripts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { CANARY, decide } from "./canary.mjs";
import { buildPassed, candidateRuns, mergedPull } from "./find-artifact.mjs";
import { byVersion } from "./metrics.mjs";
import {
  evaluate,
  isPublicSite,
  onlyStaleVersion,
  previewSmoke,
  publicSmoke,
  requestHeaders,
  smokeAfterDeploy,
} from "./smoke.mjs";
import {
  INIT_PAUSES_SECONDS,
  init,
  previewState,
  terraformEnv,
} from "./terraform.mjs";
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

// PR 39 on 2026-12-29: the first environment of a PR failed its checks. A minute
// after the deployment, one request still got Cloudflare's own 404 instead of the
// new Worker; the same job passed when it was run again.
describe("preview checks", () => {
  const env = { SITE_URL: "https://blog-pr-39.steve.workers.dev" };
  const quiet = { sleep: async () => {}, log: () => {} };

  it("waits for a new Worker to answer everywhere", async () => {
    let runs = 0;
    const failures = await previewSmoke(env, {
      ...quiet,
      run: async () =>
        ++runs < 9 ? [`${env.SITE_URL}/sitemap.xml: status 404`] : [],
    });
    assert.deepEqual(failures, []);
    assert.equal(runs, 9);
  });

  it("gives up after three minutes and returns the last failures", async () => {
    let runs = 0;
    let waited = 0;
    const failures = await previewSmoke(env, {
      log: () => {},
      sleep: async (ms) => {
        waited += ms;
      },
      run: async () => [`attempt ${++runs}`],
    });
    assert.deepEqual(failures, [`attempt ${runs}`]);
    assert.ok(waited >= 170_000, `waited ${waited} ms`);
  });

  it("logs each failed attempt", async () => {
    const lines = [];
    let runs = 0;
    await previewSmoke(env, {
      ...quiet,
      log: (line) => lines.push(line),
      run: async () => (++runs < 3 ? ["/: status 404"] : []),
    });
    assert.equal(lines.length, 2);
    assert.match(lines[0], /Attempt 1 of 18: 1 failure\(s\)[\s\S]*status 404/);
  });

  it("the preview release runs them", () => {
    const release = readFileSync(
      new URL("release.mjs", import.meta.url),
      "utf8",
    );
    assert.match(release, /async function preview[\s\S]*await previewSmoke\(/);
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

describe("terraform runs", () => {
  const secrets = {
    CLOUDFLARE_ACCOUNT_ID: "acc",
    CLOUDFLARE_TERRAFORM_TOKEN: "cf",
    TF_STATE_ACCESS_KEY_ID: "key",
    TF_STATE_SECRET_ACCESS_KEY: "secret",
  };

  it("keeps each PR environment in its own state", () => {
    assert.equal(previewState(12), "preview/pr-12/terraform.tfstate");
  });
  it("rejects anything that is not a PR number", () => {
    for (const bad of ["0", "-1", "12; rm", "", "1.5", "../prod"])
      assert.throws(() => previewState(bad));
  });

  it("points the s3 backend at the account's R2 and hands over the secrets", () => {
    const env = terraformEnv(secrets);
    assert.equal(
      env.AWS_ENDPOINT_URL_S3,
      "https://acc.r2.cloudflarestorage.com",
    );
    assert.equal(env.AWS_ACCESS_KEY_ID, "key");
    assert.equal(env.AWS_SECRET_ACCESS_KEY, "secret");
    assert.equal(env.CLOUDFLARE_API_TOKEN, "cf");
    assert.equal(env.TF_VAR_account_id, "acc");
    assert.equal(env.TF_VAR_access_email, undefined);
  });

  it("passes the personal addresses as Terraform variables when given", () => {
    const env = terraformEnv({
      ...secrets,
      TF_VAR_ACCESS_EMAIL: "a",
      TF_VAR_CONTACT_FORWARD_TO: "b",
    });
    assert.equal(env.TF_VAR_access_email, "a");
    assert.equal(env.TF_VAR_contact_forward_to, "b");
  });

  it("refuses to run without every secret", () => {
    assert.throws(
      () => terraformEnv({ ...secrets, TF_STATE_SECRET_ACCESS_KEY: "" }),
      /TF_STATE_SECRET_ACCESS_KEY/,
    );
  });
});

// Incident of 2026-12-29 (issue 67): `terraform init` could not download the checksums
// of the Cloudflare provider for a moment, and the production deployment of a merged
// PR failed before it changed anything.
describe("terraform init", () => {
  const failed = () => new Error("terraform exited with 1");
  /** Runs init on a list of outcomes, one per attempt: an error to throw, or null. */
  function run(outcomes, pauses = [1, 2]) {
    const waits = [];
    const lines = [];
    let attempts = 0;
    let thrown;
    try {
      init("prod", "prod/terraform.tfstate", {
        pauses,
        wait: (s) => waits.push(s),
        log: (line) => lines.push(line),
        attempt: () => {
          const outcome = outcomes[attempts++];
          if (outcome) throw outcome;
        },
      });
    } catch (error) {
      thrown = error;
    }
    return { attempts, waits, lines, thrown };
  }

  it("runs once, without a pause, when it works", () => {
    assert.deepEqual(run([null]), {
      attempts: 1,
      waits: [],
      lines: [],
      thrown: undefined,
    });
  });
  it("is tried again after a pause when Terraform fails", () => {
    const { attempts, waits, lines, thrown } = run([failed(), null]);
    assert.equal(thrown, undefined);
    assert.equal(attempts, 2);
    assert.deepEqual(waits, [1]);
    assert.match(lines[0], /attempt 1 failed .*new attempt in 1 s/);
  });
  it("gives up after the last pause, with Terraform's failure", () => {
    const { attempts, waits, thrown } = run([failed(), failed(), failed()]);
    assert.equal(attempts, 3);
    assert.deepEqual(waits, [1, 2]);
    assert.match(thrown.message, /exited with 1/);
  });
  it("does not retry what would fail the same way", () => {
    const { attempts, waits, thrown } = run([
      new Error("Missing environment variables: CLOUDFLARE_ACCOUNT_ID"),
    ]);
    assert.equal(attempts, 1);
    assert.deepEqual(waits, []);
    assert.match(thrown.message, /Missing environment variables/);
  });
  it("keeps the pauses short enough for a CI job", () => {
    assert.ok(INIT_PAUSES_SECONDS.length >= 1);
    assert.ok(INIT_PAUSES_SECONDS.reduce((a, b) => a + b, 0) <= 120);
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
