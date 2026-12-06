---
title: Hello, world!
highlight: Hello
description: Hello, Production! - Test de bout en bout
date: 2026-12-06
tags: []
draft: false
---

Ce blog est mon carnet de veille, de pensées et d'atelier. Vous retrouverez ici mes idées, mes expérimentations et mes retours d'expérience sur le cloud, la sécurité et l'IA, avec parfois des digressions.

Les billets seront écrits avec un regard d'architecte. Un choix, ses raisons, ses compromis. Les doutes et les erreurs en font partie. Le code est testé, les versions sont données, les sources sont citées.

Pourquoi ? Parce qu'expliquer un choix permet de le comprendre. Et parce qu'un retour d'expérience partagé évite des erreurs.

Pour commencer, le test d'usage :

```yaml
jobs:
  deploy:
    runs-on: ubuntu-latest
    environment: production
    steps:
      - run: echo "Hello, Production!"
```

Si vous lisez ceci, tous les stages de la CI/CD ont réussi. Tests et build Astro sur GitHub Actions, infrastructure Terraform, déploiement progressif sur Cloudflare Workers. La suite arrive bientôt.
