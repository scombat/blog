---
title: Le piège des tags Docker « latest »
description: Un tag mobile ne dit rien de l'image réellement déployée.
date: 2026-11-14
tags: [docker, chaine-approvisionnement]
dossier: supply-chain-logicielle
episode: 2
draft: false
---

`latest` n'est qu'un tag comme un autre, que n'importe qui avec les droits d'écriture peut déplacer. Épinglez par empreinte, comme expliqué dans [Durcir un pipeline GitHub Actions](/articles/durcir-un-pipeline-github-actions/).

```console
$ docker pull nginx:latest
latest: Pulling from library/nginx
Digest: sha256:4c0fdaa8b6341bfdeca5f18f7837462c80cff90527ee35ef185571e1c327beac
$ docker inspect --format '{{index .RepoDigests 0}}' nginx:latest
nginx@sha256:4c0fdaa8b6341bfdeca5f18f7837462c80cff90527ee35ef185571e1c327beac
```
