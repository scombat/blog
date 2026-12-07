// pnpm test:scripts
import assert from "node:assert/strict";
import { test } from "node:test";
import { PAUSES_SECONDS, withRetries } from "./browsers-install.mjs";

/** Runs withRetries on a list of exit statuses, one per attempt. */
async function run(statuses, pauses = [1, 2]) {
  const attempts = [];
  const waits = [];
  const lines = [];
  const status = await withRetries(
    (n) => {
      attempts.push(n);
      return statuses[n - 1];
    },
    { pauses, wait: (s) => waits.push(s), log: (line) => lines.push(line) },
  );
  return { status, attempts, waits, lines };
}

test("an install that works is run once, without a pause", async () => {
  assert.deepEqual(await run([0]), {
    status: 0,
    attempts: [1],
    waits: [],
    lines: [],
  });
});

// Incident of 2026-12-06: `apt-get update` could not reach one package source for
// a moment and the CI on main went red; the same job passed minutes later.
test("an install that fails is tried again after a pause", async () => {
  const { status, attempts, waits, lines } = await run([100, 0]);
  assert.equal(status, 0);
  assert.deepEqual(attempts, [1, 2]);
  assert.deepEqual(waits, [1]);
  assert.match(lines[0], /attempt 1 failed \(exit 100\), new attempt in 1 s/);
});

test("an install that keeps failing gives up with its exit status", async () => {
  const { status, attempts, waits, lines } = await run([100, 100, 2]);
  assert.equal(status, 2);
  assert.deepEqual(attempts, [1, 2, 3]);
  assert.deepEqual(waits, [1, 2]);
  assert.match(lines.at(-1), /failed 3 time\(s\), giving up/);
});

test("the pauses stay short enough for a CI job", () => {
  assert.ok(PAUSES_SECONDS.length >= 1);
  assert.ok(PAUSES_SECONDS.reduce((a, b) => a + b, 0) <= 120);
});
