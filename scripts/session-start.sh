#!/usr/bin/env bash
# Prepares a Claude Code session (local or cloud) the same way every time.
# Never fails the session: a missing tool is reported, not fatal.
set -u
cd "${CLAUDE_PROJECT_DIR:-$(git rev-parse --show-toplevel)}" || exit 0

if command -v mise >/dev/null 2>&1; then
  mise install --yes >/dev/null 2>&1 || echo "mise: install failed, check .mise.toml"
else
  echo "mise not found: tool versions from .mise.toml are not enforced in this session."
fi

pnpm install --frozen-lockfile --silent >/dev/null 2>&1 || echo "pnpm install failed."

if command -v lefthook >/dev/null 2>&1; then
  lefthook install >/dev/null 2>&1
else
  echo "lefthook not found: git hooks are not installed in this session."
fi

# Context: branch, open pull requests and alerts, method review (pnpm session:context).
node scripts/session/context.mjs 2>/dev/null || echo "Branch: $(git branch --show-current)"
git status --short | head -20
