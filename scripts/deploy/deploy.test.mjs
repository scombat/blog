// Unit tests of the deployment logic: pnpm test:scripts
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { CANARY, decide } from "./canary.mjs";
import { mergedPull, pickRun } from "./find-artifact.mjs";
import { previewWorkspace } from "./hcp.mjs";
import { byVersion } from "./metrics.mjs";
import { evaluate, requestHeaders } from "./smoke.mjs";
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
  it("picks the latest successful PR run of the head", () => {
    const runs = [
      {
        id: 1,
        run_number: 1,
        head_sha: "h",
        conclusion: "success",
        event: "pull_request",
      },
      {
        id: 2,
        run_number: 2,
        head_sha: "h",
        conclusion: "success",
        event: "pull_request",
      },
      {
        id: 3,
        run_number: 3,
        head_sha: "h",
        conclusion: "failure",
        event: "pull_request",
      },
      {
        id: 4,
        run_number: 4,
        head_sha: "h",
        conclusion: "success",
        event: "push",
      },
    ];
    assert.equal(pickRun(runs, "h").id, 2);
    assert.equal(pickRun(runs, "other"), null);
  });
});

describe("preview workspaces", () => {
  it("names the workspace after the PR", () => {
    assert.equal(previewWorkspace(12), "blog-pr-12");
  });
  it("rejects anything that is not a PR number", () => {
    for (const bad of ["0", "-1", "12; rm", "", "1.5"])
      assert.throws(() => previewWorkspace(bad));
  });
});
