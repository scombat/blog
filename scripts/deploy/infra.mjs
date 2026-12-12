// Plans, applies or destroys the infrastructure. CI only: Claude sessions
// are blocked from it by .claude/hooks/guard-bash.mjs and lib.mjs.
//
//   node scripts/deploy/infra.mjs plan prod
//   node scripts/deploy/infra.mjs apply prod
//   PR_NUMBER=12 node scripts/deploy/infra.mjs apply preview
//   PR_NUMBER=12 node scripts/deploy/infra.mjs destroy preview
import { requireEnv, setOutput } from "./lib.mjs";
import {
  PROD_STATE,
  init,
  output,
  previewState,
  terraform,
} from "./terraform.mjs";

const [action, root] = process.argv.slice(2);

// A run waits for the lock of another one (a PR plan during a deployment)
// instead of failing at once.
const LOCK = "-lock-timeout=10m";

function main() {
  if (root === "prod" && action === "plan") {
    init("prod", PROD_STATE);
    terraform("prod", ["plan", "-input=false", LOCK]);
    return;
  }

  if (root === "prod" && action === "apply") {
    init("prod", PROD_STATE);
    terraform("prod", ["apply", "-input=false", "-auto-approve", LOCK]);
    setOutput("site_url", output("prod", "site_url"));
    setOutput("worker_name", output("prod", "worker_name"));
    return;
  }

  if (root === "preview" && (action === "apply" || action === "destroy")) {
    const { PR_NUMBER } = requireEnv("PR_NUMBER");
    const state = previewState(PR_NUMBER);
    process.env.TF_VAR_pr_number = String(Number(PR_NUMBER));
    init("preview", state);

    if (action === "apply") {
      terraform("preview", ["apply", "-input=false", "-auto-approve", LOCK]);
      setOutput("site_url", output("preview", "site_url"));
      setOutput("worker_name", output("preview", "worker_name"));
      return;
    }

    // An empty state (no environment was ever created) destroys nothing.
    terraform("preview", [
      "apply",
      "-destroy",
      "-input=false",
      "-auto-approve",
      LOCK,
    ]);
    console.log(`Environment of PR ${PR_NUMBER} destroyed (${state}).`);
    return;
  }

  throw new Error("Usage: infra.mjs <plan|apply|destroy> <prod|preview>");
}

try {
  main();
} catch (error) {
  console.error(error.message);
  process.exit(1);
}
