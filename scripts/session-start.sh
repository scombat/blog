#!/usr/bin/env bash
# Prepares a Claude Code session (local or cloud) the same way every time.
# Never fails the session: a missing tool is reported, not fatal.
set -u
cd "${CLAUDE_PROJECT_DIR:-$(git rev-parse --show-toplevel)}" || exit 0

# With mise, every tool below runs at the version pinned in .mise.toml, even when
# another Node comes first in PATH (nvm, Homebrew). Without mise, PATH decides.
run() { "$@"; }
if command -v mise >/dev/null 2>&1; then
  mise install --yes >/dev/null 2>&1 || echo "mise: install failed, check .mise.toml"
  run() { mise exec -- "$@"; }
  pinned="$(run node --version 2>/dev/null)"
  found="$(node --version 2>/dev/null || echo none)"
  if [ -n "$pinned" ] && [ "$pinned" != "$found" ]; then
    echo "PATH resolves Node $found, .mise.toml pins $pinned: commands of this session do not run the pinned tools. Activate mise in the shell (README, Requirements) or prefix commands with 'mise exec --'."
  fi
else
  echo "mise not found: tool versions from .mise.toml are not enforced in this session (README, Requirements)."
fi

run pnpm install --frozen-lockfile --silent >/dev/null 2>&1 || echo "pnpm install failed."

if run lefthook version >/dev/null 2>&1; then
  run lefthook install >/dev/null 2>&1
else
  echo "lefthook not found: git hooks are not installed in this session."
fi

# Context: branch and distance to main, open pull requests and alerts, method review
# (pnpm session:context).
run node scripts/session/context.mjs 2>/dev/null || echo "Branch: $(git branch --show-current)"
git status --short | head -20
