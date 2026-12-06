#!/usr/bin/env bash
# Applies the repository settings that live in this repo (merge options,
# Actions permissions, fork policy, security features, ruleset on main).
# Idempotent. Run by a repository admin with the GitHub CLI signed in:
#   bash scripts/apply-repo-settings.sh
set -euo pipefail
REPO="${REPO:-scombat/blog}"
cd "$(git rev-parse --show-toplevel)"

# Squash commits keep only the PR title: PR bodies can carry text that must
# never reach main (see CLAUDE.md, attribution rule).
echo "Merge options"
gh api -X PATCH "repos/$REPO" --silent \
  -F allow_squash_merge=true -F allow_merge_commit=false -F allow_rebase_merge=false \
  -F allow_auto_merge=true -F delete_branch_on_merge=true -F allow_update_branch=true \
  -f squash_merge_commit_title=PR_TITLE -f squash_merge_commit_message=BLANK

actual="$(gh api "repos/$REPO" --jq '.squash_merge_commit_title + " " + .squash_merge_commit_message')"
if [ "$actual" != "PR_TITLE BLANK" ]; then
  echo "Squash commit settings not applied (got: $actual). Is this checkout up to date with main?" >&2
  exit 1
fi

echo "Secret scanning and push protection"
gh api -X PATCH "repos/$REPO" --silent --input - <<'JSON'
{"security_and_analysis":{"secret_scanning":{"status":"enabled"},"secret_scanning_push_protection":{"status":"enabled"}}}
JSON

echo "Dependabot alerts and private vulnerability reporting"
gh api -X PUT "repos/$REPO/vulnerability-alerts" --silent
gh api -X PUT "repos/$REPO/private-vulnerability-reporting" --silent

echo "Actions: read-only token, PR creation allowed (release-please)"
gh api -X PUT "repos/$REPO/actions/permissions/workflow" --silent \
  -f default_workflow_permissions=read -F can_approve_pull_request_reviews=true

echo "Actions: approval required for every external contributor"
gh api -X PUT "repos/$REPO/actions/permissions/fork-pr-contributor-approval" --silent \
  -f approval_policy=all_external_contributors

echo "Ruleset on main"
id="$(gh api "repos/$REPO/rulesets" --jq '.[] | select(.name=="main") | .id')"
if [ -n "$id" ]; then
  gh api -X PUT "repos/$REPO/rulesets/$id" --silent --input .github/rulesets/main.json
else
  gh api -X POST "repos/$REPO/rulesets" --silent --input .github/rulesets/main.json
fi

echo "Deployment environments: production deploys from main only"
gh api -X PUT "repos/$REPO/environments/production" --silent --input - <<'JSON'
{"deployment_branch_policy":{"protected_branches":false,"custom_branch_policies":true}}
JSON
if ! gh api "repos/$REPO/environments/production/deployment-branch-policies" \
  --jq '.branch_policies[].name' | grep -qx main; then
  gh api -X POST "repos/$REPO/environments/production/deployment-branch-policies" --silent \
    -f name=main -f type=branch
fi
gh api -X PUT "repos/$REPO/environments/preview" --silent

echo "Done."
