// Opens (or comments on) the GitHub issue that tracks a failed production
// deployment (validated alerting: GitHub issue, which Steve receives by
// email and in the GitHub app).
//   GITHUB_TOKEN=... GITHUB_REPOSITORY=... GITHUB_RUN_ID=... node scripts/deploy/alert.mjs
import { requireEnv } from "./lib.mjs";

const LABEL = "deploy-failure";

async function github(path, init = {}) {
  const { GITHUB_TOKEN, GITHUB_REPOSITORY } = requireEnv(
    "GITHUB_TOKEN",
    "GITHUB_REPOSITORY",
  );
  const response = await fetch(
    `https://api.github.com/repos/${GITHUB_REPOSITORY}${path}`,
    {
      ...init,
      headers: {
        Authorization: `Bearer ${GITHUB_TOKEN}`,
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
      },
    },
  );
  if (!response.ok)
    throw new Error(
      `GitHub ${path}: ${response.status} ${await response.text()}`,
    );
  return response.json();
}

try {
  const { GITHUB_REPOSITORY, GITHUB_RUN_ID, GITHUB_SHA } = requireEnv(
    "GITHUB_REPOSITORY",
    "GITHUB_RUN_ID",
    "GITHUB_SHA",
  );
  const runUrl = `https://github.com/${GITHUB_REPOSITORY}/actions/runs/${GITHUB_RUN_ID}`;
  const body = [
    `Production deployment of ${GITHUB_SHA} failed: ${runUrl}`,
    "",
    process.env.ROLLED_BACK === "true"
      ? "The canary was rolled back: the previous version serves 100 % of the traffic."
      : "Check the run: the failure happened before or outside the canary.",
    "",
    "Next steps (incident flow): diagnose, fix through a normal PR, add the test that would have caught it, write a short post-mortem here.",
  ].join("\n");

  const open = await github(`/issues?state=open&labels=${LABEL}&per_page=1`);
  if (open.length > 0) {
    await github(`/issues/${open[0].number}/comments`, {
      method: "POST",
      body: JSON.stringify({ body }),
    });
    console.log(`Commented on #${open[0].number}.`);
  } else {
    const issue = await github("/issues", {
      method: "POST",
      body: JSON.stringify({
        title: `Production deployment failed (${GITHUB_SHA.slice(0, 7)})`,
        body,
        labels: [LABEL],
      }),
    });
    console.log(`Opened #${issue.number}.`);
  }
} catch (error) {
  console.error(error.message);
  process.exit(1);
}
