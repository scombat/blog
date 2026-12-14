---
title: Exemples du style maison
---

<!-- Each line that must raise an alert ends with "expect: <check>, ...".
     Every other line must raise none. Read by test/vale.test.mjs. -->

## Ton

Ensuite, tu peux lancer le build. <!-- expect: House.Tutoiement -->

Ton pipeline échoue dès le premier job. <!-- expect: House.Tutoiement -->

Je t'explique la suite dans la prochaine section. <!-- expect: House.Tutoiement -->

Le ton reste factuel, sans changer de ton en cours de route.

On lit les tests unitaires (TU) avant le code.

Vous pouvez relire votre dépôt. <!-- expect: House.Vouvoiement, House.Vouvoiement -->

Nous nous sommes trompés, et je le dis.

## Remplissage et promotion

Il est important de noter que le cache expire. <!-- expect: House.Filler -->

Il convient d'abord de lire le plan. <!-- expect: House.Filler -->

À l'ère du cloud, rien ne change. <!-- expect: House.Filler -->

N’hésitez pas à ouvrir une issue. <!-- expect: House.Filler -->

Un outil incontournable pour les équipes. <!-- expect: House.Promotional -->

Il suffit de lancer la commande. <!-- expect: House.Minimizers -->

La version actuellement en production date de mars. <!-- expect: House.VagueTime -->

La version 1.4 est en production depuis le 3 mars 2026.

## Liens

La procédure est décrite [ici](https://example.com/). <!-- expect: House.LinkText -->

La procédure est décrite dans [le guide de migration](https://example.com/).

## Fautes de frappe

Le le cache expire après une heure. <!-- expect: House.Repetition -->

## Phrases et typographie

Cette phrase volontairement très longue enchaîne une subordonnée qui en appelle une autre, puis une troisième qui précise la deuxième, avant une incise qui rappelle le contexte du déploiement et une conclusion qui arrive bien trop tard pour le lecteur pressé. <!-- expect: House.SentenceLength -->

Le paramètre s'appelle "timeout" dans la documentation. <!-- expect: House.StraightQuotes, House.StraightQuotes -->

Le paramètre s'appelle « timeout » dans la documentation, et `"timeout"` dans le code.

Attention: le cache expire. <!-- expect: House.SpaceBeforePunctuation -->

Attention : le cache expire à 10:30, voir https://example.com/a?b=c.

A la fin, le build passe. <!-- expect: House.AccentedCapitals -->

Etat du cluster après la mise à jour. <!-- expect: House.AccentedCapitals -->

À la fin, l'État du cluster est stable et le plan A reste prêt.

La requête prend 10ms et le fichier pèse 5 GB. <!-- expect: House.Units, House.Units -->

La requête prend 10 ms, le fichier pèse 5 Go, et k8s tourne sur x86.

Un premier tiret — puis un deuxième — puis un troisième — et un quatrième — c'est trop. <!-- expect: House.Dashes -->

Une incise — une seule — suffit.

## Glossaire

Le code vit dans un repo public. <!-- expect: Glossary.Terms -->

On ouvre une pull request, puis une merge request.

Les données sont cryptées au repos. <!-- expect: Glossary.TermsError -->

Il faut commiter avant de pusher. <!-- expect: Glossary.Verbs, Glossary.Verbs -->

On fait un merge, puis un rebase.

Le dépôt est hébergé sur Github. <!-- expect: Glossary.ProductCase -->

Le dépôt est hébergé sur GitHub, à l'adresse github.com/scombat/blog.

Le plan est appliqué par terraform sur MacOS. <!-- expect: Glossary.ProductCase, Glossary.ProductCase -->

Terraform tourne sur macOS, et la commande `terraform apply` lit terraform.tfstate.

Une dépendance compromise attend dans la queue de la file.

## Exclusions

La fonction `ton_pipeline` et le bloc ci-dessous ne sont pas de la prose.

```sh
tu peux lancer "ici" le le repo Github
```

La probabilité vaut $p = 1 - (1 - q)^n$ pour $n$ dépendances.

Une formule centrée sur plusieurs lignes n'est pas lue non plus :

$$
i \approx \frac{2N \cdot B}{2N + B \cdot M_{kv}}
$$

> [!tip] Astuce Renovate
> Renovate sait remplacer un tag par son empreinte.
