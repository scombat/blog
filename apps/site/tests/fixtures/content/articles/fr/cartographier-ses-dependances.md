---
title: Cartographier ses dépendances
description: Avant de sécuriser une chaîne d'approvisionnement, il faut savoir de quoi elle est faite.
date: 2026-11-04
tags: [securite, chaine-approvisionnement, sbom]
dossier: supply-chain-logicielle
episode: 1
seoTitle: "Dépendances : la carte"
draft: false
---

Avant de durcir quoi que ce soit, on dresse l'inventaire : dépendances directes, transitives, images de base et actions de CI.

## Les dépendances directes

Le fichier de verrouillage est la source de vérité. Il décrit les versions exactes installées.

## Les dépendances transitives

Elles représentent souvent plus de 90 % du code exécuté.

## Les actions de CI

Une action GitHub est une dépendance comme une autre, avec des droits souvent plus larges. On y revient dans [Durcir un pipeline GitHub Actions](/articles/durcir-un-pipeline-github-actions/).
