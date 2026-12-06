// HCP Terraform: workspaces and Terraform runs. The token comes from
// TF_API_TOKEN, the organization from TF_CLOUD_ORGANIZATION.
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { repoRoot, requireEnv, run, warn } from "./lib.mjs";

const API = "https://app.terraform.io/api/v2";

export const roots = {
  prod: join(repoRoot, "infra/terraform/prod"),
  preview: join(repoRoot, "infra/terraform/preview"),
};

export const PROD_WORKSPACE = process.env.TF_WORKSPACE_PROD || "blog-prod";
export const PREVIEW_PROJECT =
  process.env.TF_PREVIEW_PROJECT || "blog-previews";

export function previewWorkspace(prNumber) {
  if (!/^[1-9]\d*$/.test(String(prNumber))) {
    throw new Error(`Invalid PR number: ${prNumber}`);
  }
  return `blog-pr-${prNumber}`;
}

async function api(path, init = {}) {
  const { TF_API_TOKEN } = requireEnv("TF_API_TOKEN");
  const response = await fetch(`${API}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${TF_API_TOKEN}`,
      "Content-Type": "application/vnd.api+json",
    },
  });
  if (response.status === 404) return null;
  if (!response.ok) {
    const error = new Error(
      `HCP Terraform ${init.method ?? "GET"} ${path}: ${response.status} ${await response.text()}`,
    );
    error.status = response.status;
    throw error;
  }
  return response.status === 204 ? {} : response.json();
}

function org() {
  return encodeURIComponent(
    requireEnv("TF_CLOUD_ORGANIZATION").TF_CLOUD_ORGANIZATION,
  );
}

export async function findWorkspace(name) {
  const body = await api(
    `/organizations/${org()}/workspaces/${encodeURIComponent(name)}`,
  );
  return body?.data ?? null;
}

// A forgotten PR environment destroys itself after this much inactivity.
// Needs HCP Terraform Standard or above: on the free plan the setting is
// refused and only the CI cleanup (preview-cleanup.yml) remains.
export const PREVIEW_AUTO_DESTROY = "3d";

/**
 * Creates the workspace in the previews project if it does not exist. The
 * project carries the shared variable set.
 */
export async function ensurePreviewWorkspace(name) {
  const existing = await findWorkspace(name);
  if (existing) return existing;
  const projects = await api(
    `/organizations/${org()}/projects?page%5Bsize%5D=100`,
  );
  const project = projects?.data?.find(
    (p) => p.attributes.name === PREVIEW_PROJECT,
  );
  if (!project) {
    const names = (projects?.data ?? [])
      .map((p) => p.attributes.name)
      .join(", ");
    throw new Error(
      `HCP Terraform project not found: ${PREVIEW_PROJECT} (projects visible to the token: ${names || "none"})`,
    );
  }
  const created = await api(`/organizations/${org()}/workspaces`, {
    method: "POST",
    body: JSON.stringify({
      data: {
        type: "workspaces",
        attributes: {
          name,
          "execution-mode": "remote",
          "auto-apply": false,
        },
        relationships: {
          project: { data: { type: "projects", id: project.id } },
        },
      },
    }),
  });
  try {
    await api(`/workspaces/${created.data.id}`, {
      method: "PATCH",
      body: JSON.stringify({
        data: {
          type: "workspaces",
          attributes: {
            "auto-destroy-activity-duration": PREVIEW_AUTO_DESTROY,
          },
        },
      }),
    });
  } catch (error) {
    warn(
      `Auto-destroy not set on ${name} (needs HCP Terraform Standard): ${error.message}`,
    );
  }
  return created.data;
}

/**
 * Retries `action` while it fails with HTTP 409. Right after a destroy, HCP
 * Terraform answers safe-delete with 409 "Latest workspace state is being
 * processed" until it has read the new (empty) state.
 */
export async function retryOnConflict(
  action,
  {
    attempts = 10,
    delayMs = 15_000,
    sleep = (ms) => new Promise((r) => setTimeout(r, ms)),
  } = {},
) {
  for (let attempt = 1; ; attempt++) {
    try {
      return await action();
    } catch (error) {
      if (error.status !== 409 || attempt >= attempts) throw error;
      console.warn(
        `HCP Terraform busy (409), retry ${attempt}/${attempts - 1}`,
      );
      await sleep(delayMs);
    }
  }
}

/** Deletes a workspace only if it manages nothing any more. */
export async function safeDeleteWorkspace(name) {
  const workspace = await findWorkspace(name);
  if (!workspace) return false;
  await retryOnConflict(() =>
    api(`/workspaces/${workspace.id}/actions/safe-delete`, {
      method: "POST",
    }),
  );
  return true;
}

function terraformEnv(workspace) {
  const { TF_API_TOKEN } = requireEnv("TF_API_TOKEN", "TF_CLOUD_ORGANIZATION");
  return {
    TF_TOKEN_app_terraform_io: TF_API_TOKEN,
    TF_WORKSPACE: workspace,
    TF_IN_AUTOMATION: "1",
  };
}

export function terraform(root, workspace, args, options = {}) {
  return run("terraform", [`-chdir=${roots[root]}`, ...args], {
    ...options,
    env: terraformEnv(workspace),
  });
}

export function init(root, workspace) {
  terraform(root, workspace, ["init", "-input=false"]);
}

/** Values the preview root needs, uploaded with the configuration. */
export function writePreviewVars(prNumber) {
  writeFileSync(
    join(roots.preview, "pr.auto.tfvars"),
    `pr_number = ${Number(prNumber)}\n`,
  );
}

export function output(root, workspace, name) {
  return terraform(root, workspace, ["output", "-raw", name], {
    capture: true,
  }).trim();
}
