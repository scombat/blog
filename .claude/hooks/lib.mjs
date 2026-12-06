// Shared helpers of the Claude Code hooks. A hook never does the work itself: it calls
// the repo task that Steve runs by hand (package.json scripts), so a hook, a commit
// and CI always give the same answer.
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { isAbsolute, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

/** The repository root, whatever the current directory. */
export const ROOT = fileURLToPath(new URL("../../", import.meta.url));

/** Real content: apps/site/src/content/<format>/<lang>/<slug>.md(x). */
const CONTENT = /^apps\/site\/src\/content\/[^/]+\/(fr|en)\/[^/]+\.mdx?$/;

/** The hook input (JSON on stdin). */
export function readInput(stdin = 0) {
  const text = readFileSync(stdin, "utf8");
  return text.trim() ? JSON.parse(text) : {};
}

/** A path relative to the repo root, with forward slashes ("" when outside). */
export function repoPath(file, root = ROOT) {
  if (!file) return "";
  const rel = relative(root, isAbsolute(file) ? file : resolve(root, file));
  if (rel.startsWith("..") || isAbsolute(rel)) return "";
  return rel.split(sep).join("/");
}

/** True for a piece of real content (fixtures and other files are left out). */
export function isContentFile(file, root = ROOT) {
  return CONTENT.test(repoPath(file, root));
}

const quote = (arg) => `'${String(arg).replaceAll("'", "'\\''")}'`;

/**
 * Runs a root package.json task with extra arguments, exactly as `pnpm <task>` would
 * run it (without pnpm's own start-up time), and returns its status and output.
 */
export function runTask(
  task,
  args = [],
  { root = ROOT, timeout = 60_000 } = {},
) {
  const scripts = JSON.parse(
    readFileSync(resolve(root, "package.json"), "utf8"),
  ).scripts;
  const script = scripts?.[task];
  if (!script) throw new Error(`no task "${task}" in package.json`);
  const result = spawnSync(
    "sh",
    ["-c", [script, ...args.map(quote)].join(" ")],
    {
      cwd: root,
      encoding: "utf8",
      timeout,
      env: { ...process.env, INIT_CWD: root },
      maxBuffer: 16 * 1024 * 1024,
    },
  );
  return {
    status: result.status ?? 1,
    output: `${result.stdout ?? ""}${result.stderr ?? ""}`.trim(),
  };
}

/** Writes the hook's JSON answer on stdout. */
export function answer(output) {
  process.stdout.write(`${JSON.stringify(output)}\n`);
}

/** True when the module is the script node was started with. */
export function isMain(url) {
  return process.argv[1] === fileURLToPath(url);
}
