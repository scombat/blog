#!/usr/bin/env node
// Content checks that the schema cannot express. Run by `pnpm lint` (and so by CI).
//   - every image has a non-empty alt text;
//   - no raw HTML <img> without alt;
//   - code fences declare a language (```text for plain text);
//   - Mermaid diagrams declare an accessible title (`accTitle:`);
//   - a French piece and its English translation belong to the same dossier and episode.
// Usage: node scripts/check-content.mjs [content dir...]
import { readdir, readFile } from "node:fs/promises";
import { join, relative } from "node:path";

const dirs = process.argv.slice(2);
if (dirs.length === 0) dirs.push("src/content", "tests/fixtures/content");

async function* walk(dir) {
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const e of entries) {
    const p = join(dir, e.name);
    if (e.isDirectory()) yield* walk(p);
    else if (/\.mdx?$/.test(e.name)) yield p;
  }
}

/** Returns the list of problems found in one Markdown source. */
export function checkMarkdown(source) {
  const problems = [];
  const body = source.replace(/^---\n[\s\S]*?\n---\n/, "");
  let inFence = false;
  let mermaid = undefined;
  body.split("\n").forEach((line, i) => {
    const n = i + 1;
    const fence = /^\s*(```+|~~~+)(.*)$/.exec(line);
    if (fence) {
      const info = (fence[2] ?? "").trim();
      if (!inFence && !info) {
        problems.push(
          `line ${n}: code fence without a language (use \`\`\`text for plain text)`,
        );
      }
      if (!inFence && info.split(/\s/)[0] === "mermaid")
        mermaid = { line: n, title: false };
      if (inFence && mermaid) {
        if (!mermaid.title)
          problems.push(
            `line ${mermaid.line}: Mermaid diagram without accTitle`,
          );
        mermaid = undefined;
      }
      inFence = !inFence;
      return;
    }
    if (inFence) {
      if (mermaid && /^\s*accTitle\s*:/.test(line)) mermaid.title = true;
      return;
    }
    for (const m of line.matchAll(/!\[([^\]]*)\]\(/g)) {
      if (!(m[1] ?? "").trim())
        problems.push(`line ${n}: image without alt text`);
    }
    for (const m of line.matchAll(/<img\b[^>]*>/g)) {
      if (!/\balt=["'][^"']+["']/.test(m[0]))
        problems.push(`line ${n}: <img> without alt text`);
    }
  });
  return problems;
}

function frontmatterValue(source, key) {
  const fm = /^---\n([\s\S]*?)\n---/.exec(source)?.[1] ?? "";
  return new RegExp(`^${key}:\\s*(.+)$`, "m").exec(fm)?.[1]?.trim();
}

async function main() {
  let failures = 0;
  for (const dir of dirs) {
    const files = new Map();
    for await (const file of walk(dir)) {
      const source = await readFile(file, "utf8");
      files.set(relative(dir, file), source);
      for (const p of checkMarkdown(source)) {
        console.error(`${file}: ${p}`);
        failures++;
      }
    }
    for (const [rel, source] of files) {
      const m = /^(\w+)\/en\/(.+)$/.exec(rel);
      if (!m) continue;
      const fr = files.get(`${m[1]}/fr/${m[2]}`);
      if (!fr) continue;
      for (const key of ["dossier", "episode"]) {
        if (frontmatterValue(fr, key) !== frontmatterValue(source, key)) {
          console.error(
            `${join(dir, rel)}: "${key}" differs from the French version`,
          );
          failures++;
        }
      }
    }
  }
  if (failures) {
    console.error(`\n${failures} content problem(s).`);
    process.exit(1);
  }
  console.log("Content checks passed.");
}

if (import.meta.url === `file://${process.argv[1]}`) await main();
