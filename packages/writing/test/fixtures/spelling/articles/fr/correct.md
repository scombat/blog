---
title: Durcir un pipeline GitHub Actions
description: L’article explique comment épingler les actions d'un workflow et pourquoi c’est utile.
date: 2026-12-06
tags: [securite, github-actions]
draft: true
---

Le dépôt utilise Terraform, Cloudflare Workers et Kubernetes. On crée un commit, puis une pull request.

Les développeuses et les développeurs relisent l’empreinte SHA-256 de chaque action, qu’ils mettent à jour avec Renovate.

```yaml
- uses: actions/checkout@v6
  with:
    persist-credentials: fasle
```

La commande `pnpm check:spelling` lit la documentation sur [le site](https://example.com/xyzzy-qwfp/).

La probabilité vaut $p = 1 - (1 - q)^n$.
