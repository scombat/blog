---
title: "Canary sur Cloudflare Workers : rollback automatique quand le taux d'erreur monte"
description: Déployer progressivement une nouvelle version et revenir en arrière tout seul si elle casse.
date: 2026-11-20
highlight: rollback
tags: [cloudflare, ci-cd, securite]
draft: false
---

Une nouvelle version reçoit 10 % du trafic pendant dix minutes avant d'être promue.

## Le principe

```mermaid
flowchart LR
  accTitle: Déploiement progressif avec rollback automatique
  A[Build] --> B[Upload 0 %]
  B --> C[Canary 10 %]:::key
  C -->|OK| D[Promotion 100 %]
  C -->|5xx > 1 %| E[Rollback]:::key
```

> [!timeline] git log --reverse canary
>
> - janv. 2025 · Premier déploiement (v1)
>   Tout le trafic bascule d'un coup.
>   [doc](https://developers.cloudflare.com/workers/)
> - `o` mars 2025 · Nouvelle équipe
>   L'équipe plateforme reprend le service.
> - juin 2025 · Déploiement progressif (HEAD)
>   Canary à 10 % avec rollback automatique.

## Les seuils

Le taux d'erreur de la nouvelle version est comparé à celui de la version en place.

## Le rollback

Il défait aussi l'infrastructure quand la PR mélange site et infra.
