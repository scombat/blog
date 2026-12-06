#!/usr/bin/env node
// pnpm writing:generate [--check] — rebuilds the Vale rules and the spelling words
// generated from the glossary (packages/glossary/data). With --check, writes nothing
// and fails when a generated file is missing or out of date (run by the tests).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { generatedFiles } from "../src/generate.mjs";

const check = process.argv.includes("--check");
const root = fileURLToPath(new URL("../../../", import.meta.url));
const stale = [];

for (const [href, content] of generatedFiles()) {
  const path = fileURLToPath(href);
  const current = existsSync(path) ? readFileSync(path, "utf8") : undefined;
  if (current === content) continue;
  if (check) {
    stale.push(relative(root, path));
    continue;
  }
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content);
  console.log(`updated ${relative(root, path)}`);
}

if (stale.length) {
  console.error(
    `Out of date, run \`pnpm writing:generate\`:\n${stale.map((p) => `  ${p}`).join("\n")}`,
  );
  process.exit(1);
}
