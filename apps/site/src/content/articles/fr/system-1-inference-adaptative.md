---
title: "System 1 : une architecture pour l'inférence adaptative"
description: Confier à un petit modèle spécialisé le soin de caractériser chaque
  prompt avant l'inférence, pour n'engager que les ressources qu'il exige.
date: 2026-12-16
tags:
  [
    routage-modeles,
    inference,
    llm,
    classification,
    optimisation-couts,
    open-source,
  ]
dossier: s1d1-decider-avant-d-inferer
episode: 1
seoTitle: "System 1 : l'inférence adaptative"
draft: false
---

> « I wonder how much money OpenAI has lost in electricity costs from people saying "please" and "thank you" to their models. »
>
> — Un utilisateur de X, le 15 avril 2025

> « tens of millions of dollars well spent--you never know »
>
> — [Sam Altman, en réponse, le 16 avril 2025](https://x.com/sama/status/1912646035979239430)

Des dizaines de millions de dollars pour des formules de politesse. Un remerciement, une traduction ou une revue technique : ces requêtes partent le plus souvent vers le même modèle de LLM, avec les mêmes ressources, le même effort. Elles n'exigent pourtant ni les mêmes capacités, ni la même spécialisation, ni le même budget de raisonnement, ni les mêmes outils.

Cet article défend une proposition d'architecture : confier la première décision à un modèle spécialisé, petit, entraîné pour cette seule tâche sur de vraies sessions de chat. Il lit la requête une fois et la caractérise en quelques millisecondes, pour un coût négligeable devant celui de l'inférence. Une politique d'allocation choisit ensuite le modèle, l'agent ou l'effort de raisonnement adapté, un système de routing en quelque sorte.

Ainsi on n'engage que les ressources qu'un prompt exige et la décision reste indépendante du catalogue des modèles ou d'une erreur de choix de l'utilisateur. L'approche s'adresse aux ML engineers, aux architectes et aux équipes plateforme qui exploitent ou gèrent plusieurs modèles. Dans ce dossier, nous allons parler de S1D1, un modèle totalement open-source, extensible, réentraînable sur vos propres données, que j'ai imaginé spécialement pour ces cas de figure.

## Tous les prompts ne se valent pas

En temps normal, nous faisons tous la même chose : on ouvre notre Claude Code ou notre Codex, on garde le modèle proposé par défaut, configuré une fois, il y a quelques mois et on lui confie tout. Le même modèle reformule un courriel, traduit une phrase, corrige une fonction, analyse un contrat et répond à nos « merci ». Ces usages n'ont rien de commun dans ce qu'ils exigent, d'une formule de politesse au raisonnement scientifique ou aux tâches agentiques avec tool calling.

On demande à chaque utilisateur de choisir son modèle. Mais ce choix suppose de connaître le catalogue, parfois très long, ce que chaque modèle sait faire et ce qu'il coûte. Même les plus avertis se trompent, dans un sens comme dans l'autre, ou ne sélectionnent pas de modèle du tout et continuent sur une même session. Parfois l'offre du catalogue change chaque trimestre. Cette décision est donc difficile à tenir pour le plus grand nombre.

La plupart des utilisateurs ne connaissent pas le prix de leurs demandes, ou ne peuvent pas l'évaluer correctement. Hors des équipes techniques, le coût d'une requête est invisible : il n'apparaît qu'à l'échelle de l'organisation, sur la facture. Les dizaines de millions de dollars de remerciements dont parle le CEO d'OpenAI le montrent : la requête la plus banale a un prix dès qu'elle part vers un grand modèle. Et même quand ce coût financier lui échappe, celui qui écrit le prompt, s'il n'est pas celui qui paie la facture à la fin du mois subit une autre perte : des tokens gaspillés, donc moins de quota disponible pour son cycle de production.

L'écart entre les modèles est large. Au 14 décembre 2026, dans la gamme Claude d'Anthropic, le million de tokens en entrée coûte 0,10 \$ avec Haiku 5.5 et 4 \$ avec Opus 5.5 ([tarifs publics de l'API](https://platform.claude.com/docs/en/about-claude/pricing)). Le même « merci » coûte quarante fois plus cher selon le modèle qui le reçoit.

À l'inverse, sous-évaluer les besoins ne fonctionne pas non plus. Tout envoyer au modèle le moins cher fait a priori baisser la facture et la qualité avec elle. L'utilisateur n'obtient pas satisfaction, perd confiance dans le catalogue ou le modèle. Il relance alors la tâche auprès d'un autre modèle ou depuis un autre harness : la requête est payée deux fois. Il faut donc donner à chaque requête ce qu'elle exige, ni plus ni moins.

### Ce que disent les données

La constitution du corpus d'entraînement de S1D1 nous donne déjà un ordre de grandeur. Ce corpus réunit six jeux de données publics, de trois origines :

- **WildChat** et **lmsys-chat-1m** sont de vraies sessions de chat entre des utilisateurs et des LLM. Elles forment le premier bloc du corpus : 47 172 des 98 033 prompts d'entraînement.
- **Aya** et **OASST2** sont des prompts écrits par des annotateurs humains.
- **UltraChat** et **Magpie** sont des données synthétiques générées par des LLM.

Un LLM juge, Gemma 4 31B, a annoté chaque prompt selon une grille ([model card de S1D1](https://huggingface.co/scombat/s1d1-router)). Sur la partie du corpus tirée sans rééquilibrage, deux chiffres en sortent :

- 69 % des prompts sont annotés `trivial` ou `low` en complexité ;
- 96 % sont annotés comme ne nécessitant pas d'outils.

Ces chiffres ne mesurent pas le trafic réel d'aujourd'hui mais ils nous ouvrent une fenêtre sur ce que la plupart des gens demandent à un LLM : le plus souvent, peu de chose.

La décision doit donc être prise pour chaque requête, automatiquement, avant l'inférence. C'est l'idée de l'approche System 1, que S1D1 met en œuvre.

## L'approche System 1

### Deux vitesses de pensée

Dans _Thinking, Fast and Slow_ (2011), Daniel Kahneman, psychologue, décrit deux modes de pensée. Le système 1 est rapide, automatique et peu coûteux : il reconnaît un visage ou répond à « 2 + 2 ». Le système 2 est lent et délibéré : il pose une multiplication à trois chiffres. Nous passons l'essentiel de nos journées dans le premier et nous ne mobilisons le second que lorsqu'il le faut.

> [!note]
> L'analogie a ses limites : un encodeur n'est pas une intuition et un LLM n'est pas une délibération. Nous n'en gardons qu'une idée d'architecture. Évaluer une demande et la résoudre sont deux travaux différents, qui ne demandent pas les mêmes moyens.

### De la cognition à l'architecture

Appliquée à l'inférence, cette idée nous donne trois règles :

- séparer l'évaluation d'une requête de sa résolution ;
- confier l'évaluation à un modèle spécialisé, placé avant l'inférence coûteuse ;
- produire une caractérisation structurée (un score, une classe, un booléen) plutôt qu'une suite de tokens.

La troisième règle explique la vitesse. Un LLM génère sa réponse token par token, avec une forward pass pour chacun (c'est la phase de decode décrite dans notre lab sur les contraintes matérielles de l'inférence pour le dossier vLLM). Un modèle discriminatif lit la requête en une seule forward pass et renvoie toutes ses sorties d'un coup. Il n'a rien à générer.

Le terme « System One » appliqué à des modèles de décision vient de TypeSafe[^1]. Leur modèle Jev répond à des questions posées à l'inférence et leur format d'API, `/v1/systemone`, est celui que s1d1-tantive implémente. Les architectures discriminatives et le routage neuronal existaient avant eux : RouteLLM[^2] ou le classifieur de prompts de NVIDIA[^3] en sont des exemples.

### Un modèle par apprentissage supervisé

Ce petit modèle apprend son jugement d'un LLM. Un LLM génératif sert de juge et évalue chaque prompt du corpus selon une grille fixe. Ses jugements deviennent les étiquettes sur lesquelles un encodeur discriminatif multitâche est entraîné.

Le coût du LLM est ainsi payé une fois, à l'annotation. À l'inférence, il ne reste que l'encodeur. Trois rôles sont à distinguer dans toute la suite de notre dossier :

| Rôle                  | Qui                                                                     | Quand                                       |
| --------------------- | ----------------------------------------------------------------------- | ------------------------------------------- |
| Le juge               | Un humain ou un LLM génératif (Gemma 4 31B et moi-même pour S1D1)       | Une fois, pour annoter le corpus            |
| Le modèle de décision | Un encodeur entraîné à reproduire ces jugements (S1D1)                  | À chaque requête, en quelques millisecondes |
| La politique          | Des règles externes qui exploitent les prédictions (comme S1D1-tantive) | À chaque requête, après le modèle           |

## Qui décide, et avec quoi ?

S1D1 n'est pas le seul moyen de prendre cette décision. Globalement nous comptons cinq mécanismes qui existent aujourd'hui et ils se combinent souvent dans une même solution.

| Mécanisme                         | Principe                                                        | Forces et limites                                                                                    | Exemple                                                       | Le même usage avec S1D1                                                                                                                           |
| --------------------------------- | --------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| Heuristiques                      | Des règles déterministes sur la requête (longueur, mots-clés)   | Simples, explicables, presque gratuites. Ne comprennent pas le sens                                  | L'heuristique par défaut de l'Auto Router de LiteLLM[^4]      | Les règles s'écrivent sur ses trois sorties (seuils de paliers, exceptions par tâche ou par besoin d'outils) au lieu de mots-clés et de longueurs |
| LLM-as-router                     | Un LLM génératif lit la demande et produit la décision          | Flexible, critères modifiables dans le prompt. Coût et latence d'un appel LLM, variabilité           | Le classifieur LLM de LiteLLM, un petit LLM qui lit la grille | S1D1 prend sa place, au même point d'entrée, en quelques millisecondes seulement et pour une fraction du prix                                     |
| Apprentissage sur les préférences | Prédire quelle réponse un humain préférerait entre deux modèles | Optimise ce que les utilisateurs préfèrent. Dépend des modèles comparés et des données de préférence | RouteLLM                                                      | Le choix entre un modèle fort et un modèle faible se fait avec le score de complexité et un seuil                                                 |
| Supervision par un juge LLM       | Un modèle discriminatif apprend les évaluations d'un LLM        | Spécialisé, rapide, sorties structurées. Dépend de la grille et du juge                              | S1D1                                                          | C'est son mécanisme                                                                                                                               |
| Modèle de décision généraliste    | Évaluer des questions ou des critères fournis à l'inférence     | Dimensions libres, sans réentraînement. Calibration à vérifier pour chaque critère                   | Jev (TypeSafe)                                                | Les décisions dynamiques se construisent en composant ses trois sorties                                                                           |

Avec un seul modèle et une politique, S1D1 couvre donc l'usage de quatre mécanismes sur cinq et une partie du cinquième. La nuance porte sur ce dernier : composer trois prédictions avec des règles permet beaucoup de décisions, mais une question libre (dynamique) posée à l'inférence reste le terrain de Jev.

## Que cherche-t-on à prédire ?

« Complexe », « difficile » et « coûteux » sont souvent pris l'un pour l'autre. Ce sont six notions distinctes :

| Concept            | Définition                                                                                                                      |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------- |
| Complexité         | Le niveau de connaissance, de compréhension et de maîtrise des consignes nécessaire pour bien répondre, selon une grille donnée |
| Difficulté         | Ce qu'un modèle particulier peine à faire pour satisfaire la demande                                                            |
| Nature de la tâche | La catégorie de la demande : traduire, coder, résumer, raisonner                                                                |
| Besoin d'outils    | La nécessité de mobiliser des capacités externes au modèle : recherche, fichiers, exécution de code                             |
| Coût               | Les ressources consommées pendant l'exécution                                                                                   |
| Qualité            | Le degré auquel la réponse satisfait les exigences de la requête                                                                |

Quatre exemples montrent qu'elles ne varient pas ensemble :

- traduire un texte de plusieurs milliers de mots est simple et coûteux à exécuter ;
- une question de mathématiques d'une ligne peut demander un niveau expert ;
- demander la météo est trivial et nécessite un outil externe ;
- une tâche de programmation est souvent mieux traitée par un modèle spécialisé que par un généraliste plus fort ailleurs.

### Pourquoi un score ne suffit pas

Un routeur qui ne connaît que la complexité range les modèles sur une seule échelle. Avec quatre niveaux de LLM, il envoie une requête au niveau 3 sans savoir si ce modèle est bon dans la tâche demandée.

Le besoin réel croise deux axes : le niveau exigé et la nature de la tâche. Un score seul ne permet pas ce croisement, quel que soit le nombre de niveaux. S1D1 prédit la complexité, la tâche et le besoin d'outils dans la même forward pass. La politique peut donc choisir le modèle spécialisé du bon niveau et pas seulement un niveau. Il est aussi possible de combiner des modèles S1D1 en layers afin de router différemment en fonction des types de prompt ou du besoin de tooling.

### La complexité comme variable intermédiaire

La complexité sert à deux réglages. Elle estime d'abord le niveau de capacité nécessaire, donc le modèle à choisir. Elle règle ensuite l'effort de raisonnement : un problème complexe appelle un grand modèle avec un effort élevé, un problème simple un petit modèle avec un effort faible. Cette corrélation est un choix de conception, pas une loi.

![Score de l'Artificial Analysis Intelligence Index pour Haiku 5.5, Sonnet 5.5, Opus 5.5 et Fable 5.2 à chaque niveau d'effort, de low à max : les courbes se chevauchent. Une droite relie Haiku en low, Sonnet en medium, Opus en high et Fable en xhigh, un point par bande de complexité S1D1 (seuils à 0,25, 0,50 et 0,75).](./system-1-inference-adaptative/scores.svg "Scores : Artificial Analysis Intelligence Index v5.0.2, relevés le 16 décembre 2026. Droite et seuils : exemple de politique")

Les vingt combinaisons de modèle et d'effort se chevauchent : Fable 5.2 en effort low dépasse Sonnet 5.5 en xhigh. La droite en relie quatre, une par bande de complexité prédite par S1D1 : c'est un exemple de politique. Elle ne retire rien à l'utilisateur, qui peut toujours changer à la fois de modèle et d'effort, commencer par Haiku en high puis passer à Opus en low, selon son bon vouloir. Les scores sont ceux de l'Artificial Analysis Intelligence Index, publiés sur la page de chaque modèle : [Haiku 5.5](https://www.artificialanalysis.ai/models/releases/claude-haiku-5-5), [Sonnet 5.5](https://www.artificialanalysis.ai/models/releases/claude-sonnet-5-5), [Opus 5.5](https://www.artificialanalysis.ai/models/releases/claude-opus-5-5) et [Fable 5.2](https://www.artificialanalysis.ai/models/releases/claude-fable-5-2).

Pour passer du score au modèle, il manque une information : ce que chaque modèle du catalogue sait faire à chaque niveau. On l'obtient en évaluant les modèles cibles, ce qui donne des courbes de performance selon la complexité et la nature des tâches.

### Le cas le plus courant en entreprise

Beaucoup d'organisations consomment leurs modèles par des API : Amazon Bedrock, Microsoft Azure AI Foundry ou les API des fournisseurs de modèles. Leur catalogue est une gamme de généralistes, du plus petit au plus capable, facturés au token.

Dans ce cadre, la complexité seule est déjà exploitable : on envoie chaque prompt au modèle le moins cher capable d'y répondre. Le bénéfice porte sur trois plans : le coût, l'inférence (latence et capacité consommée) et l'impact environnemental. Le croisement avec la tâche s'ajoute quand le catalogue contient des modèles spécialisés.

S1D1 fournit les trois variables de cette décision : la complexité, la tâche et le besoin d'outils. Il ne prédit pas la qualité de réponse d'un LLM en particulier : c'est ce qui le rend indépendant du catalogue.

## Caractériser puis décider et enfin exécuter

L'architecture tient en trois responsabilités, portées par trois composants distincts : un modèle de décision caractérise la requête, une politique décide, une ressource exécute. Cette ressource est un LLM généraliste, un modèle spécialisé, un agent, un workflow ou tout autre programme. C'est là que se dépense l'essentiel du calcul et c'est le terrain d'exploration de notre dossier sur vLLM.

### Caractériser

Le modèle de décision lit le prompt et produit une représentation de ses exigences : une complexité estimée, une tâche, un besoin d'outils. Il ne désigne aucun modèle, aucun agent, aucun fournisseur.

```text
> Quelle est la capitale de l'Australie ?

{
  "complexity_score": 0.01,
  "complexity_tier":  "trivial",
  "task":             "information_seeking",
  "needs_tools":      false
}
```

### Décider

Une politique externe confronte ces exigences aux ressources disponibles et aux contraintes : capacités et spécialisations des modèles, outils, coût, latence, disponibilité, sécurité, confidentialité, qualité attendue. Elle peut être déterministe, statistique ou hybride.

En voici une, qui reprend les quatre destinations du graphique plus haut. C'est un exemple : la table se règle sur son propre trafic.

```python
POLICY = {
    # (needs_tools, tier): (model, effort)
    (False, "trivial"): ("claude-haiku-5-5",  "low"),
    (False, "low"):     ("claude-sonnet-5-5", "medium"),
    (False, "medium"):  ("claude-opus-5-5",   "high"),
    (False, "high"):    ("claude-fable-5-2",  "xhigh"),
    (True,  "trivial"): ("claude-opus-5-5",   "high"),
    (True,  "low"):     ("claude-opus-5-5",   "high"),
    (True,  "medium"):  ("claude-fable-5-2",  "xhigh"),
    (True,  "high"):    ("claude-fable-5-2",  "xhigh"),
}

def route(needs_tools: bool, tier: str) -> tuple[str, str]:
    return POLICY[needs_tools, tier]
```

Le principe reste le même quand la politique grossit : choisir la ressource la moins coûteuse capable d'atteindre la qualité attendue. Les mêmes prédictions servent plusieurs usages :

| Cas d'usage        | Ce que la politique fait des prédictions                     |
| ------------------ | ------------------------------------------------------------ |
| Complexity routing | Choisir un LLM selon le niveau de complexité estimé          |
| Semantic routing   | Choisir une famille de modèles selon la nature de la tâche   |
| Agent routing      | Choisir un agent selon les besoins opérationnels             |
| Adaptive reasoning | Adapter le budget de raisonnement d'un LLM                   |
| Workflow routing   | Choisir une chaîne de traitement prédéfinie                  |
| Dynamic decision   | Composer plusieurs prédictions avec des règles ou un wrapper |

### Ce que le découplage permet

Trois éléments restent indépendants : les exigences estimées de la requête, les capacités des ressources et la politique d'allocation. On peut donc, sans réentraîner le modèle de décision :

- ajouter ou retirer des modèles et des agents ;
- modifier les contraintes économiques et les seuils de qualité ;
- changer de politique ou en appliquer plusieurs à partir de la même caractérisation ;
- adapter les budgets de raisonnement.

Deux changements demandent un nouveau travail. Une nouvelle dimension de caractérisation demande un réentraînement. Un nouveau modèle cible demande de recalibrer les politiques.

## S1D1, notre fil rouge

S1D1 est le modèle de décision que j'ai conçu pour mettre cette architecture en œuvre. Son nom se lit « System One, Decision One » et son acronyme sonne comme R2-D2. Son serveur, un petit clin d'œil aussi : tantive. C'est le nom du vaisseau où R2-D2 apparaît pour la première fois dans la célèbre saga.

### Le modèle

S1D1 est, on l'a déjà vu, un encodeur : `jhu-clsp/mmBERT-base`[^5], 307 millions de paramètres, fine-tuné par apprentissage supervisé sur près de 100k prompts annotés par le juge[^6] et calibré sur quelques centaines de prompts annotés de ma main. Il couvre 138 langues et lit le dernier message de l'utilisateur dans une session, sans historique ni system prompt.

Il produit trois prédictions en une seule forward pass :

- un score de complexité entre 0,01 et 1 (régression), avec quatre repères : `trivial`, `low`, `medium`, `high` ;
- la tâche, parmi 19 catégories (classification) ;
- le besoin d'outils (classification binaire).

### Une tête pour 21 sorties

L'encodeur est partagé par les trois prédictions. Au-dessus, une seule tête de classification standard produit 21 sorties : 1 pour le score, 19 pour les tâches, 1 pour le besoin d'outils. C'est ce qui permet trois réponses en une passe, sans code spécifique dans le modèle publié.

La tête se remplace. On garde l'encodeur et on entraîne ses propres classes : ses propres tâches, ses propres routes. Chaque équipe peut ainsi personnaliser complètement le modèle selon ses besoins : classer plus finement les tâches de code, par exemple, en distinguant le debug, la revue et l'architecture, ou encore les langages et les technos.

### Quatre tailles, un format par cible

Le modèle existe en quatre variantes (full, compact, small, tiny), de 649 Mo à 85 Mo en PyTorch fp16. Chacune échange de la fidélité à la grille contre de la vitesse et de la mémoire.

| Cible         | Format                             |
| ------------- | ---------------------------------- |
| GPU           | PyTorch fp16, GGUF f16 (llama.cpp) |
| Apple Silicon | MLX 8-bit                          |
| CPU           | ONNX int8                          |

Le format CPU existe pour que chacun puisse utiliser le modèle sans GPU. Ce n'est pas une contrainte de conception : S1D1 tourne sur GPU comme sur CPU pour pouvoir être déployé n'importe où sans forcément avoir besoin d'un Blackwell hors de prix.

### Pourquoi mmBERT et pas Laya

Laya[^7] est un modèle de décision bâti sur le même encodeur. Nous avons fait deux essais avant d'entraîner le nôtre.

Le premier : utiliser Laya tel quel. Il ne prédit pas la complexité selon notre grille, ni la tâche et le besoin d'outils dans la même passe. Sur notre bench, son accord avec les juges est de 0,405 (variante anglaise) et de 0,119 (variante multilingue), contre 0,807 pour S1D1, sur les mêmes 360 prompts en quatre langues (anglais, français, russe, chinois)[^8].

Le second : repartir de l'encodeur de Laya. Les deux bases ont été entraînées sur les mêmes données. mmBERT-base donne de meilleurs résultats sur toutes les métriques de validation, d'un à deux points. Repartir d'un encodeur déjà spécialisé dans la décision n'apporte donc rien de plus que le modèle généraliste dont il est issu. Le détail sera dans le post suivant.

### L'écosystème

Quatre dépôts ouverts couvrent le cycle complet :

| Composant                                                                | Responsabilité                                                                                                                                                           |
| ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| [s1d1-router](https://huggingface.co/scombat/s1d1-router) (Hugging Face) | Le modèle publié et ses variantes, avec le script d'entraînement et la grille du juge. Vous y trouverez tout ce dont vous avez besoin pour réentraîner votre propre S1D1 |
| [s1d1-bench](https://github.com/scombat/s1d1-bench)                      | Évaluation reproductible et comparaison avec d'autres approches pour vérifier que tout se passe bien au fil des versions et se positionner vis-à-vis des autres modèles  |
| [s1d1-tantive](https://github.com/scombat/s1d1-tantive)                  | Serving du modèle, contraintes d'inférence et exposition des décisions. Un exemple à étendre facilement pour vos propres besoins                                         |
| [s1d1-alliance](https://github.com/scombat/s1d1-alliance)                | Instance communautaire, collecte et traitement des données pour améliorer le modèle sur les données anonymisées des volontaires                                          |

Le schéma suivant montre un exemple complet d'architecture : le chemin d'une requête, puis, si elle est activée, la boucle qui réentraîne le modèle.

![Architecture complète autour de S1D1 : l'utilisateur envoie son prompt par un harness à une gateway (LiteLLM), qui transmet le dernier message de l'utilisateur à s1d1-tantive (cache, délestage, S1D1) et reçoit un JSON (complexité, tâche, outils), puis route vers un LLM léger, un LLM frontier ou un agent. Si elle est activée, une boucle d'amélioration capture les prompts : sauvegarde, anonymisation, réentraînement, évaluation, registry d'équipe, puis redéploiement vers s1d1-tantive.](./system-1-inference-adaptative/architecture.svg "Le chemin d'une requête, s1d1-tantive et la boucle d'amélioration")

> [!note]
> La politique et les ressources n'appartiennent pas à S1D1 : elles sont propres à chaque déploiement et configurables. La collecte par alliance n'est pas faite par défaut ni même nécessaire pour utiliser le modèle.

## Clarifications

Pour éviter tout malentendu, voici ce qui est acquis aujourd'hui et ce qui dépend de chaque installation.

| Ce que l'on affirme                                                                                                                 | Où ça en est                             |
| ----------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------- |
| S1D1 lit un prompt et renvoie trois informations : sa complexité, sa tâche et son besoin d'outils                                   | Fait : c'est le modèle publié            |
| Ses réponses sont proches de celles des juges LLM                                                                                   | Mesuré : accord de 0,807 sur notre bench |
| S1D1 servi par tantive : complexity routing avec LiteLLM dans des PME / ETI et grands comptes, API publique sur l'instance alliance | En production                            |
| Routage par tâche, par agent, par workflow et effort de raisonnement, par une politique externe                                     | Testés                                   |
| Quel modèle réussit quel niveau de complexité                                                                                       | Dépend des modèles de chaque catalogue   |
| Ce que le routage fait gagner en coût, en qualité et en latence                                                                     | Dépend de chaque déploiement             |

Les 69 % de prompts simples de la première section ne sont donc pas 69 % d'économies. Ils disent où chercher : dans nos exemples, pour un même prompt, entre un Haiku 5.5 en low et un Fable 5.2 en xhigh, la différence de coût avoisine les ×80, ou plus.

## La suite

Cet article ouvre un dossier de six épisodes :

| Épisode          | Sujet                                                                                                                              |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| 2 · Le modèle    | Du corpus au modèle : sources publiques, juge LLM, grille d'annotation, mmBERT et quatre variantes                                 |
| 3 · Le benchmark | Mesurer la fidélité à une grille de jugement : méthodologie, baselines, métriques et limites                                       |
| 4 · Tantive      | Servir une décision sous contrainte de latence : inférence CPU, concurrence, deadlines, délestage, prompts longs et quantification |
| 5 · Alliance     | Exploiter une instance communautaire : architecture, sécurité, collecte, anonymisation et limites                                  |
| 6 · Le routage   | Établir les courbes de capacité des modèles cibles et mesurer les effets d'une politique de routage sur un déploiement concret     |

Parallèlement, nous avons un [dossier de labs sur vLLM](/dossiers/vllm-optimisation-production/) où l'on étudie l'exécution de l'inférence et l'optimisation des ressources mobilisées. S1D1 étudie leur sélection et leur allocation, avant l'exécution.

[^1]: [Documentation de TypeSafe](https://docs.typesafe.ai/introduction), System One Models et Jev.

[^2]: [RouteLLM: Learning to Route LLMs with Preference Data](https://arxiv.org/abs/2406.18665) (2024).

[^3]: [NVIDIA prompt-task-and-complexity-classifier](https://huggingface.co/nvidia/prompt-task-and-complexity-classifier), sur Hugging Face.

[^4]: L'intégration de S1D1 comme classifieur de l'Auto Router est décrite dans [la documentation de s1d1-tantive](https://github.com/scombat/s1d1-tantive/blob/main/docs/litellm.md).

[^5]: [mmBERT: A Modern Multilingual Encoder with Annealed Language Learning](https://arxiv.org/abs/2509.06888) (2025).

[^6]: [Model card de s1d1-router](https://huggingface.co/scombat/s1d1-router), sur Hugging Face.

[^7]: [laya-multilingual](https://huggingface.co/convaiinnovations/laya-multilingual), publié par Convai Innovations.

[^8]: Accord (QWK) avec la médiane de trois juges, sur 360 prompts : [README de s1d1-bench](https://github.com/scombat/s1d1-bench).
