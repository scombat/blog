// After a merge on main, finds the site build of the merged PR so that
// exactly what was tested is deployed (validated flow "merge on main").
// main only accepts squash merges of PRs rebased on main, so the merge
// commit and the PR head have the same tree; this is checked, and the build
// is never reused when they differ.
//
//   GITHUB_TOKEN=... GITHUB_REPOSITORY=scombat/blog GITHUB_SHA=<sha> \
//     node scripts/deploy/find-artifact.mjs
import { requireEnv, setOutput } from "./lib.mjs";

export const ARTIFACT = "site-dist";

async function github(path) {
  const { GITHUB_TOKEN, GITHUB_REPOSITORY } = requireEnv(
    "GITHUB_TOKEN",
    "GITHUB_REPOSITORY",
  );
  const response = await fetch(
    `https://api.github.com/repos/${GITHUB_REPOSITORY}${path}`,
    {
      headers: {
        Authorization: `Bearer ${GITHUB_TOKEN}`,
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
      },
    },
  );
  if (!response.ok) throw new Error(`GitHub ${path}: ${response.status}`);
  return response.json();
}

/** Picks the merged PR whose squash produced this commit. */
export function mergedPull(pulls, sha) {
  return pulls.find((p) => p.merged_at && p.merge_commit_sha === sha) ?? null;
}

// The job of ci.yml that builds the site and uploads the artifact. Auto-merge
// fires as soon as this required job passes, while other jobs of the same run
// (the PR preview) may still be running: only this job's result counts.
export const BUILD_JOB = "ci";

/** PR runs of the head, newest first, whatever their overall status. */
export function candidateRuns(runs, headSha) {
  return runs
    .filter((r) => r.head_sha === headSha && r.event === "pull_request")
    .sort((a, b) => b.run_number - a.run_number);
}

/** True when the build job of a run passed. */
export function buildPassed(jobs) {
  return jobs.some((j) => j.name === BUILD_JOB && j.conclusion === "success");
}

async function main() {
  const { GITHUB_SHA } = requireEnv("GITHUB_SHA");
  const pull = mergedPull(
    await github(`/commits/${GITHUB_SHA}/pulls`),
    GITHUB_SHA,
  );
  if (!pull) throw new Error(`No merged PR produced ${GITHUB_SHA}.`);

  const [merge, head] = await Promise.all([
    github(`/git/commits/${GITHUB_SHA}`),
    github(`/git/commits/${pull.head.sha}`),
  ]);
  if (merge.tree.sha !== head.tree.sha) {
    throw new Error(
      `PR #${pull.number} head ${pull.head.sha} and ${GITHUB_SHA} differ: refusing to reuse its build.`,
    );
  }

  const { workflow_runs: runs } = await github(
    `/actions/workflows/ci.yml/runs?head_sha=${pull.head.sha}&event=pull_request&per_page=100`,
  );
  let run = null;
  for (const candidate of candidateRuns(runs, pull.head.sha)) {
    const { jobs } = await github(
      `/actions/runs/${candidate.id}/jobs?per_page=100`,
    );
    if (buildPassed(jobs)) {
      run = candidate;
      break;
    }
  }
  if (!run)
    throw new Error(
      `No CI run with a successful ${BUILD_JOB} job for PR #${pull.number} at ${pull.head.sha}.`,
    );

  const { artifacts } = await github(
    `/actions/runs/${run.id}/artifacts?name=${ARTIFACT}`,
  );
  if (!artifacts.some((a) => a.name === ARTIFACT && !a.expired)) {
    throw new Error(`CI run ${run.id} has no ${ARTIFACT} artifact.`);
  }

  setOutput("run_id", String(run.id));
  setOutput("pr_number", String(pull.number));
  setOutput("pr_title", pull.title.replace(/[\r\n]/g, " "));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((error) => {
    console.error(error.message);
    process.exit(1);
  });
}
