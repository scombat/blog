---
title: Hardening a GitHub Actions pipeline
description: Pin actions by digest, reduce token permissions and isolate fork pull requests.
date: 2026-12-12
updated: 2027-01-03
changes:
  - date: 2027-01-03
    note: Added the section on Renovate; fixed the permissions example.
highlight: Hardening
featured: true
tags: [security, supply-chain, github-actions, ci-cd]
dossier: software-supply-chain
episode: 3
related: []
translationOf: durcir-un-pipeline-github-actions
sourceHash: 8c81f200e23f6681
draft: false
---

A CI pipeline often has more rights than any developer on the team: it reads secrets, pushes images and deploys to production. That makes it a prime target[^1].

## Why tags are not enough

A Git tag can be moved. Reference: [GitHub Actions security guide](https://docs.github.com/actions/security-guides). See also [the Docker tags trap](/notes/piege-tags-docker-latest/).

> [!note]
> Lightweight Git tags carry no signature: nothing guarantees who created them.

> [!tip] Renovate tip
> Renovate can replace a tag with its digest and keep the version in a comment, with `pinDigests`.

> [!warning]
> A pinned action is still a dependency to update.

> [!danger]
> Never run `pull_request_target` with the code of a fork pull request: the secrets would be exposed.

## Pinning by digest

```diff lang=yaml title=".github/workflows/ci.yml"
 steps:
-  - uses: actions/checkout@v6
+  - uses: actions/checkout@08eba0b27e820071cde6df949e0beb9ba4906955 # v6
   - run: pnpm ci
```

```bash
pnpm install --frozen-lockfile
pnpm ci
```

## Reducing token permissions

| Permission | Before | After |
| ---------- | ------ | ----- |
| contents   | write  | read  |
| packages   | write  | none  |
| id-token   | write  | write |

<div class="grid">

| Job   | Duration | Cache |
| ----- | -------: | ----- |
| lint  |     12 s | yes   |
| test  |     48 s | yes   |
| build |     95 s | no    |

</div>

![Pipeline diagram: commit, CI, deployment](../fr/pipeline.svg "The pipeline, from commit to deployment.")

## Isolating fork pull requests

> A pipeline is only as secure as the least secure of its dependencies.
>
> — A wise colleague

The probability that at least one of $n$ independent dependencies is compromised:

$$
P = 1 - \prod_{i=1}^{n} (1 - p_i)
$$

## What Renovate changes

Renovate opens one pull request per update, with the digest and the version.

## Summary

Three changes, a much smaller attack surface.

[^1]: See the public incidents of 2025 involving compromised popular actions.
