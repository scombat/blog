// Runs Vale (pinned in .mise.toml) with the repo configuration (.vale.ini).
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

export const ROOT = fileURLToPath(new URL("../../../", import.meta.url));

/**
 * Lints files and returns Vale's alerts, keyed by the paths as given.
 * @param {string[]} files
 * @param {{ cwd?: string }} [options]
 * @returns {{ alerts: Record<string, Array<{ Line: number, Span: [number, number], Check: string, Message: string, Severity: string }>> }}
 */
export function runVale(files, { cwd = ROOT } = {}) {
  const result = spawnSync(
    "vale",
    ["--config", `${ROOT}.vale.ini`, "--output=JSON", "--no-exit", ...files],
    { cwd, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 },
  );
  if (result.error?.code === "ENOENT")
    throw new Error(
      "Vale is not installed: run `mise install` (version pinned in .mise.toml).",
    );
  if (result.status !== 0)
    throw new Error(`Vale failed:\n${result.stderr || result.stdout}`);
  return { alerts: JSON.parse(result.stdout || "{}") };
}
