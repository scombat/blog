---
title: Durcir un pipeline GitHub Actions
description: Épingler les actions par empreinte, réduire les permissions du jeton et isoler les PR de forks.
date: 2026-12-12
updated: 2027-01-03
changes:
  - date: 2027-01-03
    note: Ajout de la section sur Renovate ; correction de l'exemple de permissions.
highlight: Durcir
featured: true
tags: [securite, chaine-approvisionnement, github-actions, ci-cd]
dossier: supply-chain-logicielle
episode: 3
related: [canary-cloudflare-workers]
draft: false
---

Un pipeline CI a souvent plus de droits que n'importe quel développeur de l'équipe : il lit les secrets, pousse des images et déploie en production. C'est donc une cible de choix[^1].

## Pourquoi les tags ne suffisent pas

Un tag Git peut être déplacé. Référence : [guide de sécurité GitHub Actions](https://docs.github.com/actions/security-guides). Voir aussi [le piège des tags Docker](/notes/piege-tags-docker-latest/).

> [!note]
> Les tags Git légers ne portent aucune signature : rien ne garantit qui les a créés.

> [!tip] Astuce Renovate
> Renovate sait remplacer un tag par son empreinte et garder la version en commentaire, avec `pinDigests`.

> [!warning]
> Une action épinglée reste une dépendance à mettre à jour.

> [!danger]
> Ne jamais exécuter `pull_request_target` avec le code d'une PR de fork : les secrets seraient exposés.

## Épingler par empreinte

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

## Réduire les permissions du jeton

| Permission | Avant | Après |
| ---------- | ----- | ----- |
| contents   | write | read  |
| packages   | write | aucun |
| id-token   | write | write |

<div class="grid">

| Job   | Durée | Cache |
| ----- | ----: | ----- |
| lint  |  12 s | oui   |
| test  |  48 s | oui   |
| build |  95 s | non   |

</div>

![Schéma du pipeline : commit, CI, déploiement](./pipeline.svg "Le pipeline, du commit au déploiement.")

## Isoler les PR de forks

> Un pipeline est aussi sûr que la moins sûre de ses dépendances.
>
> — Une collègue avisée

La probabilité qu'au moins une de $n$ dépendances indépendantes soit compromise :

$$
P = 1 - \prod_{i=1}^{n} (1 - p_i)
$$

## Ce que Renovate change

Renovate ouvre une PR par mise à jour, avec l'empreinte et la version.

## Bilan

Trois changements, une surface d'attaque nettement réduite.

[^1]: Voir les incidents publics de 2025 sur des actions populaires compromises.
