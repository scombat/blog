// Checks on the Turborepo task graph (turbo.json): pnpm test:scripts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const read = (path) =>
  JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));
const { tasks } = read("../turbo.json");
const site = read("../apps/site/package.json").scripts;

// Incident of 2026-12-06: the end-to-end tests of a PR failed because the site built
// from the test fixtures held the real content. Astro keeps one content store per
// project (node_modules/.astro/data-store.json, and the generated modules of .astro/):
// two Astro commands that read different content folders must never run at the same
// time, or one gets the content of the other. In the other direction, the build that is
// deployed would hold the fixtures.
test("the fixtures build waits for every Astro task that reads the real content", () => {
  const astro = (script) => /\bastro (build|check|sync)\b/.test(script);
  const real = Object.entries(site)
    .filter(([, script]) => astro(script) && !script.includes("CONTENT_DIR="))
    .map(([name]) => name)
    .filter((name) => name in tasks);
  assert.deepEqual(real.sort(), ["build", "typecheck"]);
  for (const name of real) {
    assert.ok(
      tasks["build:fixtures"].dependsOn.includes(name),
      `build:fixtures must depend on ${name}`,
    );
  }
});

test("the end-to-end tests wait for the fixtures build", () => {
  assert.ok(tasks["test:e2e"].dependsOn.includes("build:fixtures"));
});
