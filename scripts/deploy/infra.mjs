// Applies or destroys the infrastructure through HCP Terraform (remote runs:
// the Cloudflare token never leaves HCP). CI only: Claude sessions are
// blocked from apply/destroy by .claude/hooks/guard-bash.mjs.
//
//   node scripts/deploy/infra.mjs apply prod
//   PR_NUMBER=12 node scripts/deploy/infra.mjs apply preview
//   PR_NUMBER=12 node scripts/deploy/infra.mjs destroy preview
import {
  PROD_WORKSPACE,
  ensurePreviewWorkspace,
  findWorkspace,
  init,
  output,
  previewWorkspace,
  safeDeleteWorkspace,
  terraform,
  writePreviewVars,
} from "./hcp.mjs";
import { requireEnv, setOutput } from "./lib.mjs";

const [action, root] = process.argv.slice(2);

async function main() {
  if (root === "prod" && action === "apply") {
    init("prod", PROD_WORKSPACE);
    terraform("prod", PROD_WORKSPACE, [
      "apply",
      "-input=false",
      "-auto-approve",
    ]);
    setOutput("site_url", output("prod", PROD_WORKSPACE, "site_url"));
    setOutput("worker_name", output("prod", PROD_WORKSPACE, "worker_name"));
    return;
  }

  if (root === "preview") {
    const { PR_NUMBER } = requireEnv("PR_NUMBER");
    const workspace = previewWorkspace(PR_NUMBER);
    writePreviewVars(PR_NUMBER);

    if (action === "apply") {
      await ensurePreviewWorkspace(workspace);
      init("preview", workspace);
      terraform("preview", workspace, [
        "apply",
        "-input=false",
        "-auto-approve",
      ]);
      setOutput("site_url", output("preview", workspace, "site_url"));
      setOutput("worker_name", output("preview", workspace, "worker_name"));
      return;
    }

    if (action === "destroy") {
      if (!(await findWorkspace(workspace))) {
        console.log(`No workspace ${workspace}: nothing to destroy.`);
        return;
      }
      init("preview", workspace);
      terraform("preview", workspace, [
        "apply",
        "-destroy",
        "-input=false",
        "-auto-approve",
      ]);
      await safeDeleteWorkspace(workspace);
      console.log(`Workspace ${workspace} destroyed and deleted.`);
      return;
    }
  }

  throw new Error("Usage: infra.mjs <apply|destroy> <prod|preview>");
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
