---
title: Hello, world!
highlight: Hello
description: Hello, Production! - An end-to-end test
date: 2026-12-06
tags: []
translationOf: hello-world
sourceHash: 70bbb9089fc6f209
draft: false
---

This blog is my notebook: what I follow, what I think and what I build. Here you will find my ideas, my experiments and my field notes on cloud, security and AI, with the occasional digression.

The posts will be written from an architect's point of view. A choice, its reasons, its trade-offs. Doubts and mistakes are part of it. Code is tested, versions are stated, sources are cited.

Why? Because explaining a choice helps you understand it. And because sharing field notes saves others from the same mistakes.

To start with, the usual test:

```yaml
jobs:
  deploy:
    runs-on: ubuntu-latest
    environment: production
    steps:
      - run: echo "Hello, Production!"
```

If you are reading this, every stage of the CI/CD pipeline passed. Tests and Astro build on GitHub Actions, Terraform infrastructure, gradual deployment on Cloudflare Workers. More coming soon.
