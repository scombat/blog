---
title: Hardening a GitHub Actions pipeline
description: Pin actions by digest, reduce token permissions and isolate fork pull requests.
date: 2026-12-12
highlight: Hardening
featured: true
tags: [security, supply-chain, github-actions, ci-cd]
dossier: supply-chain-logicielle
episode: 3
draft: false
---

A CI pipeline often has more rights than any developer on the team.

## Why tags are not enough

A Git tag can be moved.

> [!note]
> Lightweight Git tags carry no signature.

## Pinning by digest

```bash
pnpm install --frozen-lockfile
```

## Reducing token permissions

Grant `contents: read` by default.
