---
title: "Fabriquer un modèle de décision : du jugement à l'apprentissage"
description: "Comment S1D1 a été fabriqué : une grille de jugement, un LLM juge, un corpus de 115 000 prompts annotés et un encodeur entraîné en trois heures."
date: 2026-12-17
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
episode: 2
updated: 2026-12-17
changes:
  - date: 2026-12-17
    note: Figure de descente de gradient remplacée par une vue en trois dimensions.
seoTitle: Fabriquer un modèle de décision
draft: false
---

Le premier épisode de ce dossier défendait une architecture : confier à un petit modèle le soin de caractériser chaque prompt avant l'inférence. Dans celui-ci, nous verrons comment ce modèle, S1D1, a été fabriqué.

Entraîner l'encodeur a pris trois heures sur mon Mac. L'essentiel du travail est ailleurs : au-delà de l'idée, décider ce que le modèle doit apprendre, l'écrire dans une grille, choisir et encadrer un LLM-as-judge pour qu'il annote selon mon intention. Il a surtout fallu rechercher des datasets accessibles et de qualité, vérifier qu'ils sont fiables, utiles et pratiques, puis construire le corpus. Restait à regarder ce qui a réellement été appris. Je n'ai trouvé aucun jeu de données libre et public qui annote la complexité d'un prompt telle que je voulais la prédire. Il a fallu transformer un jugement subjectif, sans vérité terrain observable, en un problème d'apprentissage supervisé.

Chaque section présente un choix, son alternative et ce qui a tranché. La méthode ne se limite pas au routage de LLM : elle sert à construire tout modèle de décision, pour choisir un workflow, un agent ou une stratégie de RAG.

## 1. Formaliser le problème

Avant de chercher des données, il faut écrire ce que le modèle doit rendre. Pour S1D1, ce sont trois prédictions sur un prompt : sa complexité, sa tâche et son besoin d'outils. Cinq contraintes encadrent ce choix.

- **Aucun corpus ne répondait à l'objectif.** Aucun des six jeux de données publics retenus ne porte de score de complexité. Seul Magpie fournit des indices de difficulté et de catégorie produits eux aussi par un LLM. J'aurais préféré partir de prompts réels. J'ai mis en place des plateformes d'IA chez plusieurs clients et j'ai proposé à chacun un side model qui aurait observé les prompts de ses employés pour entraîner un classifieur à lui. Tous ont refusé malgré un accord explicite et des données anonymisées puis caviardées. Le corpus part donc de données publiques.
- **La complexité est un jugement.** Sans grille commune, deux lecteurs compétents classent le même prompt à des paliers différents. La grille écrit ce jugement pour qu'un autre lecteur puisse l'appliquer et le discuter.
- **Une seule forward pass.** Les trois prédictions sortent ensemble afin que la décision coûte quelques millisecondes.
- **Indépendance du catalogue.** Le modèle décrit la requête sans regarder quel LLM saurait y répondre.
- **Toutes les langues.** Les prompts réels n'arrivent pas qu'en anglais.

Chaque prédiction a ensuite son type. La tâche est une classification à 19 classes et le besoin d'outils une classification binaire. La complexité est une régression : un score continu entre 0,01 et 1. Le juge annote en paliers convertis en ancres (0,01, 0,25, 0,50, 0,75 et 1). J'ai préféré un score parce que les paliers sont ordonnés : prendre un prompt trivial pour un low est une petite erreur et le prendre pour un expert en est une grosse. Un score porte cet ordre et la loss pénalise davantage les grands écarts. L'espacement régulier des ancres est une convention que j'ai choisie : rien ne dit que low est aussi loin de medium que high l'est d'expert. Le score laisse aussi chaque déploiement placer ses propres seuils sans avoir besoin d'un réentraînement.

Reste ce que le modèle lit. S1D1 lit un seul message sans historique ni system prompt. Il a été entraîné sur des prompts qui se comprennent sans contexte. C'est aussi ce que tantive ou même LiteLLM lui transmettent : uniquement le dernier message de l'utilisateur.

## 2. Apprendre quoi ?

Le juge reçoit une grille comme system prompt et un prompt à la fois. Il rend un objet JSON à trois champs. Pour « What is the latest stable version of Terraform? » la grille attend :

```json
{ "complexity": "trivial", "task": "information_seeking", "needs_tools": true }
```

La question demande un fait connu et ce fait change à chaque release : le palier est trivial et le besoin d'outils est réel.

La grille définit les cinq paliers de complexité, les 19 tâches et ce qui compte comme un besoin d'outils. Voici les paliers avec un prompt annoté par le juge.

| Palier  | Ancre | Ce que la demande exige                                                                                                                 | Exemple                                                                                                                                  |
| ------- | ----- | --------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| trivial | 0,01  | Aucune connaissance particulière, une seule consigne explicite                                                                          | When did the first moon landing occur?                                                                                                   |
| low     | 0,25  | Des connaissances courantes ou une compétence de base, quelques consignes explicites sans contrainte cachée                             | How does a central vacuum system work in a home?                                                                                         |
| medium  | 0,50  | Des connaissances de domaine, plusieurs contraintes à tenir ensemble ou un texte fourni de taille moyenne à comprendre                  | Explain the structure and function of vectors in genetic engineering.                                                                    |
| high    | 0,75  | Des connaissances spécialisées de niveau professionnel, de nombreuses contraintes qui interagissent ou un contexte fourni long ou dense | Develop a Haskell-powered API that provides real-time streaming data and integrates with a database.                                     |
| expert  | 1,00  | Des connaissances rares de spécialiste ou de recherche, des exigences que seul un expert du domaine peut vérifier                       | Design a Byzantine-fault-tolerant consensus protocol that works with fewer than 3f+1 nodes using trusted hardware, and argue its safety. |

Les quatre premiers exemples viennent du jeu de test. L'exemple expert a été écrit pour la grille.

Cette grille est la spécification de S1D1 : le modèle apprend ce que le juge en comprend. Elle a connu huit versions. Trois questions ont décidé de sa forme.

### La complexité dépend-elle du modèle qui répond ?

Ma première grille définissait un palier par le modèle capable de répondre : trivial pour ce qu'un petit modèle réussit, expert pour ce qui met souvent en échec les meilleurs. Prenons une demande de code hors de portée d'un petit modèle aujourd'hui. Si sa prochaine génération la réussit, le label devient faux et le corpus est à réannoter. Chaque évolution du catalogue aurait demandé un réentraînement.

Le juge décrit désormais ce que la demande exige : les connaissances, les contraintes à tenir ensemble, le contexte fourni à comprendre. La grille le lui dit en une phrase : « Describe the demand itself, not which model could meet it. » Choisir le modèle qui a ces capacités revient à la politique de routage.

### Faut-il prédire le raisonnement à part ?

Résumer un rapport technique de quarante pages demande beaucoup de connaissances et peu d'étapes. Une énigme logique demande l'inverse. Je voulais annoter ces deux dimensions : “complexity” pour les connaissances, “reflection” pour le travail intermédiaire avant la réponse. La seconde aurait servi à régler le budget de thinking du LLM choisi.

J'ai d'abord vérifié que la distinction s'annotait. Sur 71 prompts Claude Opus a donné le même palier aux deux dimensions dans 72 % des cas. J'ai ensuite posé au juge une question plus courte : ce prompt demande-t-il moins, autant ou plus de réflexion que sa complexité ne le suggère ? Sept configurations de juges open-weight ont répondu « autant » dans 78 à 95 % des cas. La plus sensible a retrouvé 5 des 20 écarts d'Opus et en a signalé 10 autres.

Aucun juge ne reproduisait la distinction assez fidèlement pour fabriquer des données d'entraînement. J'ai retiré cette prédiction faute de supervision fiable. Cette expérience mesure la capacité des juges à annoter l'écart. La question de savoir si complexité et raisonnement sont deux dimensions distinctes reste ouverte.

### Que faire quand l'information manque ?

« Optimise ma requête SQL, elle est trop lente. » La requête n'est pas jointe. Il peut s'agir de retirer une jointure inutile ou de revoir l'indexation d'une table de plusieurs milliards de lignes.

J'ai commencé par annoter deux portées : l'objectif d'ensemble et la prochaine étape. Ici l'étape consiste à demander la requête, une action simple, alors que l'objectif peut être difficile. Sur 38 prompts réels annotés par Opus les deux portées n'ont différé qu'une fois. Je les ai retirées.

Le juge peut alors rendre null à la place d'un palier. La grille précise : « Unknown is not medium, and unknown is not low. » Donner un palier à ces prompts ajoutait une supervision sans fondement qu'il m'a initialement été difficile d'identifier. Entre 1 et 1,5 % des prompts annotés sont concernés selon la vague. Ils restent dans le corpus avec leur tâche et leur besoin d'outils : la demande SQL est bien du code. Leur complexité sort du calcul de la loss (section 6).

La grille finale retient trois prédictions : celles dont S1D1 a besoin et que je savais faire annoter.

## 3. Fabriquer la supervision

Le juge est google/gemma-4-31B-it servi par vLLM 0.31.0 sur un GPU H200 loué à l'heure sur Hugging Face Jobs. Le modèle en pleine précision tient sur une seule de ces cartes à 5 $ l'heure. Le banc projetait huit heures pour 140 000 prompts contre près de trois jours sur mon Mac avec un juge local moins fidèle. Il reçoit la grille et le prompt seul. Il raisonne dans un budget de 512 tokens de thinking puis rend son JSON à temperature 0. Ce réglage lui fait choisir chaque fois le token le plus probable : un même prompt reçoit presque toujours le même label. Raisonner avant de répondre rapproche ses labels de la référence. Le plafond borne le coût de chaque appel et coupe les raisonnements qui tournent en boucle. Un schéma JSON strict contraint la sortie et chaque réponse est revalidée côté client. Ce montage est une knowledge distillation : un LLM de 31 milliards de paramètres est le teacher et notre encodeur mmBERT de 307 millions de paramètres le student. La grille dit au teacher quoi juger et le student n'en reçoit que les labels.

### Quel juge choisir ?

Je n'avais aucune vérité terrain pour départager des juges. J'ai constitué un banc de 85 prompts annotés par Claude Opus : des prompts réels, des paires construites pour ne faire varier qu'un facteur et trois entrées invalides. Opus y sert de point de comparaison : ses labels restent discutables.

Quatre modèles open-weight ont passé ce banc en sept configurations, avec et sans thinking. Gemma 4 avec thinking arrive en tête ou à égalité sur chaque champ. Qwen3.8 le suit à 12 points sur la tâche. DeepSeek fait jeu égal avec thinking mais il demande quatre GPU, coûte 2,3 fois plus et part en boucle sur 0,9 % des prompts réels. Gemma 4 tient sur un seul H200. Ses poids sont publics : quiconque peut rejouer l'annotation. Le thinking lui apporte 12 points d'accord sur la complexité. Doubler son budget à 1 024 tokens ne déplace aucun score et coûte 18 % plus cher. Avec la grille finale ce juge donne le même palier qu'Opus pour 76 % des prompts, la même tâche pour 88 % et le même besoin d'outils pour 96 %.

### Le juge suit-il ma grille ?

L'accord avec Opus compare deux modèles entre eux. J'ai relu moi-même, corrigé et validé plusieurs centaines de prompts annotés. L'exercice m'a été difficile. Un humain juge la complexité et la réflexion d'instinct. Penser ce qu'elles signifient pour un modèle demande un effort à chaque prompt. Le juge réserve trivial à moins de prompts que moi. La frontière entre trivial et low reviendra dans les erreurs du modèle (section 7).

### Le juge se répète-t-il ?

À temperature 0 environ 3,4 % des prompts changent d'au moins un label entre deux passes. vLLM regroupe les requêtes concurrentes en batches dont la composition varie d'une passe à l'autre. S1D1 apprend des labels dont une petite part bouge d'elle-même. Ce bruit entre dans la supervision et compte dans la lecture des résultats. L'accord entre deux passes du juge sert de point de comparaison : un student qui apprend le comportement majoritaire de son teacher peut le dépasser.

### Annoter 115 000 prompts

Le job envoie 256 requêtes simultanées et le banc mesurait 18 200 appels par heure. Il pousse ses labels dans un dépôt privé sur Hugging Face toutes les cinq minutes. Relancer la même commande suffit à reprendre après une interruption : les prompts déjà annotés sont skip. La révision du modèle est épinglée et le job vérifie l'empreinte de la grille avant le premier appel. Le calcul a coûté environ 45 $ tests compris, soit 0,39 $ pour 1 000 annotations.

## 4. Construire le corpus

Le corpus compte 115 000 prompts annotés tirés de six jeux de données publics.

| Source        | Nature                                      | Prompts |
| ------------- | ------------------------------------------- | ------- |
| WildChat      | Conversations réelles avec ChatGPT          | 30 000  |
| lmsys-chat-1m | Conversations réelles avec 25 LLM           | 25 000  |
| UltraChat     | Dialogues synthétiques                      | 20 000  |
| Aya           | Prompts multilingues écrits par des humains | 18 000  |
| Magpie        | Instructions synthétiques                   | 15 000  |
| OASST2        | Conversations écrites par des volontaires   | 7 000   |

Après découpage il reste 98 033 prompts d'entraînement en 138 langues, 4 914 de validation et 10 000 de test.

### Comment tirer les prompts ?

Chaque source est découpée en cellules : une langue et un palier de longueur parmi cinq, de moins de 16 tokens à plus de 1 024. Chaque cellule a une cible et des bornes. L'anglais de lmsys-chat-1m est fixé à 65 % et chaque langue d'Aya reçoit entre 100 et 500 prompts. Dans une cellule les prompts sont triés par le hash SHA-256 de leur clé : le tirage se rejoue à l'identique sans graine aléatoire. Les 10 000 prompts de test sont réservés en premier.

### Un corpus représentatif suffit-il ?

La première vague de 29 900 prompts suivait ce plan. Une fois annotée elle contenait 2,9 % de high, trois expert et cinq tâches sous 1,5 %. Un corpus fidèle à l'usage réel montre surtout des demandes simples. Le modèle y aurait vu trop peu de cas difficiles pour apprendre à les reconnaître.

Pour la seconde vague j'ai fait pré-trier 300 000 prompts par le même juge sans thinking, un passage à 11 $. Ce pré-tri repère les candidats high, expert et les tâches rares. Chaque prompt retenu est ensuite annoté avec la configuration complète : les labels de pré-tri n'entrent jamais dans l'entraînement. Avec les deux vagues la part de high passe de 2,9 à 6,8 % et les expert de 3 à 81.

### Le test est-il étanche ?

Les sources contiennent des copies : un même gabarit rempli cent fois, une question reposée à un mot près. J'ai comparé chaque prompt des deux vagues à ceux du test par MinHash sur des séquences de cinq caractères. J'ai écarté les 2 053 prompts trop proches d'un prompt de test, avec une similarité de Jaccard d'au moins 0,8. Les quasi-doublons restants vont ensemble en entraînement ou en validation.

Cette règle laisse passer les gabarits dont le corps varie. J'en ai repéré 22 familles présentes des deux côtés, soit 300 prompts du test. Je les ai gardées et chaque métrique du test est rapportée deux fois : sur les 10 000 prompts et sur les 9 700 hors familles.

## 5. Choisir l'architecture

S1D1 part de [mmBERT-base](https://huggingface.co/jhu-clsp/mmBERT-base) : un encodeur ModernBERT de 22 couches et 307 millions de paramètres sous licence MIT. Il accepte 8 192 tokens et sa fiche déclare 1 833 langues. Il se charge avec la classe de classification standard de Transformers sans code spécifique.

### Quelles contraintes ?

J'avais fixé quatre critères avant de regarder les modèles : moins d'un milliard de paramètres, une licence permissive, un type standard de Transformers et la couverture des langues du corpus. La licence a écarté le plus de candidats : Gemma 3, Llama 3.2, LFM2 ou Jina v3 posent des conditions à répercuter sur tout modèle dérivé. Les langues ont écarté les encodeurs classiques : XLM-RoBERTa s'arrête à 512 tokens et il lui manque neuf langues d'Aya, EuroBERT en couvre quinze. Restaient mmBERT et deux petits décodeurs Qwen.

### Encodeur ou décodeur ?

Un décodeur lit le prompt de gauche à droite et un encodeur le lit en entier dans les deux sens. La seule comparaison contrôlée que j'ai trouvée, [Ettin](https://arxiv.org/abs/2507.11412), entraîne des paires encodeur et décodeur sur les mêmes données. Sur la tâche de classification MNLI un encodeur de 150 millions de paramètres y dépasse un décodeur de 400 millions. Les routeurs publiés que j'ai relevés et qui lisent seulement le prompt utilisent eux aussi des encodeurs de 100 à 400 millions de paramètres. mmBERT-base demande enfin environ quatre fois moins de calcul par étape d'entraînement que Qwen3-0.6B.

### Repartir d'un encodeur déjà spécialisé ?

[Laya](https://huggingface.co/convaiinnovations/laya-multilingual) est un modèle de décision construit sur mmBERT-base : son encodeur a déjà été fine-tuné pour des décisions de ce type. J'ai comparé les deux points de départ sur un pilote de 30 000 prompts et deux epochs. mmBERT-base finit devant sur chaque métrique, de 1 à 2 points d'exactitude et de F1. L'écart est petit et mesuré sur une seule seed : j'en retiens que le modèle d'origine fait au moins aussi bien. Il évite aussi une conversion de poids.

## 6. Entraîner trois prédictions

```mermaid
flowchart TD
  accTitle: Du prompt aux trois prédictions de S1D1
  P["Prompt, 1 024 tokens au plus"] --> E["mmBERT-base, 22 couches"]
  E --> M["Mean pooling"]
  M --> H["Une tête, 21 sorties"]
  H --> C["Sortie 0 : complexité"]
  H --> T["Sorties 1 à 19 : tâche"]
  H --> O["Sortie 20 : besoin d'outils"]
```

Le modèle est un mmBERT-base suivi d'une seule tête de 21 sorties. La sortie 0 est un nombre : la complexité. Les sorties 1 à 19 sont les logits des 19 tâches et la sortie 20 le logit du besoin d'outils. Une forward pass donne les trois prédictions.

### Comment additionner trois objectifs ?

Chaque prédiction a sa loss (c.-à-d. le nombre qui mesure l'écart entre la prédiction et le label et que l'on cherche à réduire pendant l'entraînement) : une erreur quadratique moyenne (MSE) pour la complexité, une cross-entropy pour la tâche, une cross-entropy binaire pour le besoin d'outils. Les cibles sont les labels du juge. La loss totale est la somme des trois. Après chaque batch le gradient indique dans quel sens bouger chaque poids pour la faire baisser. Les prédictions les plus éloignées du label y pèsent le plus.

![Surface de loss en trois dimensions avec deux creux et deux sommets, colorée du bleu au rouge. Deux descentes de gradient partent de deux points voisins sur un versant et aboutissent chacune dans un creux différent.](./fabriquer-un-modele-de-decision/gradient-descent-3d.png "Deux descentes de gradient sur la même surface : chaque pas suit la pente et le point de départ décide du minimum atteint")

$$
\mathcal{L} = \underbrace{\frac{1}{|N|}\sum_{i \in N}\left(\hat{y}_i - \frac{s_i - 0{,}5}{0{,}25}\right)^2}_{\text{complexité}} + \underbrace{\mathrm{CE}(\hat{t}, t)}_{\text{tâche}} + \underbrace{\mathrm{BCE}(\hat{o}, o)}_{\text{besoin d'outils}}
$$

La formule se lit terme par terme. Chacun est calculé sur un batch de 32 prompts.

**Le terme de complexité**

Il mesure de combien de paliers le modèle se trompe sur chaque prompt. L'écart est mis au carré puis on en fait la moyenne : c'est une MSE (mean squared error ou erreur quadratique moyenne). Une erreur de deux paliers y coûte quatre fois plus qu'une erreur d'un palier.

$$
\mathcal{L}_{\text{complexité}} = \frac{1}{|N|}\sum_{i \in N}\left(\hat{y}_i - \frac{s_i - 0{,}5}{0{,}25}\right)^2
$$

Pour chaque prompt $i$ de l'ensemble $N$, $\hat{y}_i$ est la sortie 0 du modèle et $s_i$ le score du juge. La cible est $(s_i - 0{,}5) / 0{,}25$. On élève la différence au carré, on additionne sur $N$ puis on divise par $|N|$, le nombre de prompts de $N$. $N$ désigne les prompts dont la complexité est connue : ceux que le juge a rendus null sortent de ce terme et comptent dans les deux autres.

**Le terme de tâche**

Le modèle répartit 100 % de confiance entre les 19 tâches. S'il met tout sur la bonne la pénalité vaut zéro. Elle vaut 0,7 à 50 % de confiance et 4,6 à 1 %.

$$
\mathcal{L}_{\text{tâche}} = \mathrm{CE}(\hat{t}, t) = -\log p(t) \qquad p(k) = \frac{e^{\hat{t}_k}}{\sum_{j=1}^{19} e^{\hat{t}_j}}
$$

Une fonction softmax transforme les 19 logits $\hat{t}$ en 19 probabilités dont la somme vaut 1. La pénalité est l'opposé du logarithme de $p(t)$, la probabilité donnée à la tâche $t$ choisie par le juge.

**Le terme de besoin d'outils**

Le modèle donne une seule probabilité, celle que le prompt demande des outils. La pénalité suit la même règle que pour la tâche avec deux réponses possibles au lieu de 19.

$$
\mathcal{L}_{\text{outils}} = \mathrm{BCE}(\hat{o}, o) = -\left[o \log p + (1 - o)\log(1 - p)\right] \qquad p = \frac{1}{1 + e^{-\hat{o}}}
$$

Une fonction sigmoïde transforme le logit $\hat{o}$ en une probabilité $p$ entre 0 et 1. $o$ vaut 1 si le juge a répondu oui et 0 sinon : un seul des deux logarithmes compte pour chaque prompt.

Une somme sans coefficient suppose des termes du même ordre de grandeur. Avec un score entre 0 et 1 la MSE serait minuscule face aux deux cross-entropies et la complexité pèserait peu dans le gradient. J'exprime la cible en unités de palier : low vaut −1, medium 0, high 1 et expert 2. La MSE se situe alors entre 0,3 et 0,5 quand les cross-entropies vont de 0,5 à 1,5. Je n'ai pas cherché de meilleur équilibre. En sortie le score est reconverti par 0,5 + 0,25 × sortie puis borné entre 0,01 et 1.

### Faut-il corriger le suréchantillonnage ?

La seconde vague a gonflé la part des cas difficiles. Chaque ligne du corpus porte un poids qui ramène l'ensemble à sa distribution naturelle. Un prompt high y pèse 0,42 et un prompt low 1,07. Multiplier la loss de chaque prompt par son poids revient à entraîner sur les proportions de la première vague, celles de l'usage réel. J'ai testé ce poids sur le pilote de 30 000 prompts. Complexité et tâche bougent de moins de 0,01. Le modèle retrouve 162 high sur 311 au lieu de 197 et le F1 du besoin d'outils descend de 0,616 à 0,594. J'ai entraîné sans poids. Ils restent dans le jeu de données.

### Quel protocole ?

- Fine-tuning complet sans LoRA, AdamW, weight decay de 0,01, batch de 32, fp32.
- Learning rate de 3e-5, le milieu de la plage usuelle pour ces encodeurs. Je n'en ai essayé aucun autre.
- Warmup linéaire sur 5 % des steps puis décroissance linéaire, gradient clipping à 1,0, seed 42 (FTW), 1 024 tokens au plus par prompt.
- Trois epochs sur les 98 033 prompts. Le modèle publié est celui de la fin du run : aucun checkpoint n'a été choisi sur la validation.
- Le test a été évalué une seule fois en fin de run. Il n'a servi à aucun choix.

L'entraînement a pris 3 h 02 sur mon Mac, un M4 Max avec PyTorch MPS, pour 7,46 Go de mémoire.

## 7. Ce que le modèle a appris, et moi aussi !

Le test compte 10 000 prompts que le modèle n'a jamais vus. Chaque prédiction y est comparée au label du juge.

| Prédiction      | Mesure     | Test complet | Hors familles de gabarits | Bornes   | Le mieux     |
| --------------- | ---------- | ------------ | ------------------------- | -------- | ------------ |
| Complexité      | MAE        | 0,070        | 0,071                     | 0 à 0,99 | Le plus bas  |
| Complexité      | QWK        | 0,710        | 0,694                     | −1 à 1   | Le plus haut |
| Tâche           | Exactitude | 0,858        | 0,855                     | 0 à 1    | Le plus haut |
| Tâche           | F1 macro   | 0,761        | 0,760                     | 0 à 1    | Le plus haut |
| Besoin d'outils | F1         | 0,647        | 0,621                     | 0 à 1    | Le plus haut |
| Besoin d'outils | AUROC      | 0,954        | 0,949                     | 0 à 1    | Le plus haut |

La colonne « Hors familles de gabarits » refait le calcul sur 9 700 prompts. Elle retire les 300 prompts du test bâtis sur un gabarit que l'entraînement contient aussi (section 4) : le modèle a pu y reconnaître une tournure déjà vue. Elle sert de contrôle : si les deux colonnes sont proches le score ne doit presque rien à ces prompts plus faciles.

- **MAE** (mean absolute error, erreur absolue moyenne) : l'écart moyen entre le score prédit et celui du juge. Ici 0,070 pour 0,25 entre deux paliers.
- **QWK** (quadratic weighted kappa ou kappa pondéré quadratique) : l'accord sur les paliers au-delà du hasard. Il pénalise davantage les erreurs lointaines et 1 vaut un accord parfait.
- **Exactitude** : la part des prompts dont la tâche prédite est celle du juge.
- **F1** : un seul nombre pour la précision (la part des prédictions justes) et le rappel (la part des cas retrouvés). C'est leur moyenne harmonique : elle reste basse dès que l'une des deux l'est. Un modèle qui répondrait toujours oui aurait un rappel parfait et un F1 médiocre.
- **F1 macro** : la moyenne des F1 de chaque tâche sans tenir compte de leur fréquence.
- **AUROC** (area under the receiver operating characteristic curve ou aire sous la courbe ROC) : la probabilité qu'un prompt qui demande des outils reçoive un score plus haut qu'un prompt qui n'en demande pas. La courbe ROC trace pour chaque seuil possible la part des vrais oui retrouvés face à la part des non pris pour des oui. L'aire sous cette courbe vaut 0,5 pour un tirage au hasard et 1 pour un classement parfait : elle juge le modèle sans dépendre du seuil choisi.

### Où se trompe-t-il sur la complexité ?

| Juge \ Modèle  | trivial | low       | medium    | high    | expert |
| -------------- | ------- | --------- | --------- | ------- | ------ |
| trivial (718)  | **395** | 312       | 11        | 0       | 0      |
| low (6 450)    | 115     | **5 804** | 528       | 2       | 1      |
| medium (2 506) | 5       | 744       | **1 674** | 83      | 0      |
| high (217)     | 0       | 9         | 68        | **140** | 0      |
| expert (3)     | 0       | 1         | 1         | 1       | **0**  |

Le modèle donne le palier du juge pour 81 % des prompts. Sur 1 881 erreurs 30 seulement dépassent un palier. Il retrouve 90 % des low, 67 % des medium et 65 % des high.

La frontière la plus fragile sépare trivial de low : 312 trivial sur 718 sont classés low. C'est aussi celle où le juge et moi divergions (section 3). Le student hérite ici d'une frontière que son teacher, et moi même, traçons mal.

Le modèle ne retrouve aucun des trois expert du test. Avec 81 exemples sur 105 000 ce palier est très peu représenté : c'est l'explication la plus probable. Trois prompts ne permettent pas de le mesurer.

Un membre de la communauté Hugging Face l'avait relevé en commentaire de [l'article où je présentais son benchmark](https://huggingface.co/blog/scombat/measuring-a-prompt-complexity-router-against-local). Je lui ai répondu que je cherchais justement des cas réels pour réunir assez d'annotations expert et réentraîner le modèle. C'est la raison d'être de [s1d1-alliance](https://github.com/scombat/s1d1-alliance), l'instance communautaire du modèle ouverte sur [s1d1.qoo.gy](https://s1d1.qoo.gy) : elle est gratuite et garde en échange les prompts qu'elle reçoit. Ils sont anonymisés avant d'être conservés. Toute l'infrastructure qui la fait tourner est publiée dans son dépôt et ses pipelines GitHub Actions sont en accès libre.

### Et sur la tâche ?

Cinq tâches atteignent 0,90 de F1 ou plus : information_seeking, writing, coding_debugging, math, translation. Les tâches rares restent basses malgré la seconde vague : 0,56 pour data_analysis avec 28 prompts de test et 0,38 pour action_execution avec 18. À ces effectifs un prompt de plus ou de moins déplace le score de plusieurs points.

Cette liste de 19 tâches dépend du corpus : elle décrit ce que contiennent six jeux de conversations publiques. Je ne l'ai pas affinée davantage. Un corpus de réentraînement tiré d'un usage réel portera des tâches plus précises. Celui qui fabrique son propre modèle de décision a tout intérêt à définir les siennes d'après les demandes qu'il reçoit vraiment (section 9).

### Et sur le besoin d'outils ?

Le test contient 405 prompts qui demandent des outils, soit 4 %. L'export fp16 du modèle en annonce 360 dont 247 à raison : une précision de 0,69 et un rappel de 0,61. L'AUROC de 0,954 montre qu'il les classe bien au-dessus des autres. Le F1 plus modeste vient du seuil de 0,5 que je n'ai pas calibré : un déploiement peut le régler selon ce que lui coûte un outil chargé pour rien.

### Et hors de l'anglais ?

60 % du test est écrit dans une autre langue que l'anglais. Sur ces 6 027 prompts la MAE est de 0,068 contre 0,073 en anglais et l'exactitude de la tâche de 0,851 contre 0,869. Le recul porte sur le besoin d'outils : un F1 de 0,604 contre 0,695. Par langue les effectifs tournent autour de 100 prompts et l'incertitude sur une exactitude y atteint 7 à 9 points. Je ne classe pas les langues entre elles.

### Que valent ces chiffres ?

La colonne de droite retire les 300 prompts des familles de gabarits (section 4). Le QWK perd 0,016 et le F1 du besoin d'outils 0,026 : une part du score venait de gabarits déjà vus. Les autres mesures bougent à peine.

Toutes ces mesures comparent le modèle à son juge. Elles disent s'il reproduit le jugement de ce teacher. Elles ne disent pas encore s'il a appris la grille elle-même ou la lecture qu'en fait son juge : c'est la question du prochain épisode.

## 8. Réduire le modèle

S1D1 existe en quatre tailles. Les trois plus petites sont des students du modèle complet.

| Variante | Ce qu'elle est                                                       | Paramètres | Poids en fp16 | QWK (test) | Exactitude tâche (test) |
| -------- | -------------------------------------------------------------------- | ---------- | ------------- | ---------- | ----------------------- |
| full     | mmBERT-base, 22 couches, vocabulaire de 256 000 tokens               | 307 M      | 649 Mo        | 0,710      | 0,858                   |
| compact  | le même avec un vocabulaire de 32 000 tokens                         | 136 M      | 308 Mo        | 0,671      | 0,833                   |
| small    | mmBERT-small, 22 couches plus étroites, vocabulaire de 32 000 tokens | 55 M       | 146 Mo        | 0,651      | 0,824                   |
| tiny     | mmBERT-small réduit à 6 couches, vocabulaire de 32 000 tokens        | 24 M       | 85 Mo         | 0,573      | 0,761                   |

Pour les deux mesures le plus haut est le mieux. Chaque variante est publiée en quatre formats : PyTorch fp16, GGUF f16, MLX 8 bits et ONNX int8.

Les comparaisons qui suivent sont mesurées sur une validation réduite à quatre des six sources, soit 3 130 prompts. Le modèle complet y obtient 0,779 de QWK.

### Où sont les paramètres ?

Sur les 307 millions de paramètres de mmBERT-base près des deux tiers servent au vocabulaire : une ligne de nombres par token pour 256 000 tokens. Les 22 couches qui lisent le prompt en comptent 110 millions. Le premier levier est donc le vocabulaire.

J'ai gardé les 32 000 tokens les plus fréquents du corpus. Ils couvrent 90,9 % des tokens rencontrés : le reste est la longue traîne des langues rares. Sans réentraînement le QWK de validation tombe de 0,779 à 0,727. La perte me paraît déjà acceptable pour un modèle plus de deux fois plus léger. Une seule epoch de distillation le ramène à 0,760 : c'est la variante compact.

### Que veut dire distiller ici ?

En section 3 le student ne recevait que les labels du juge. Ici le teacher est le modèle complet et je dispose de ses logits (les scores bruts qu'il donne à chaque réponse avant de trancher). Le student apprend alors deux choses à parts égales : le label du juge et la répartition complète des scores du teacher. Cette répartition porte plus d'information qu'un label seul : elle dit aussi quelles réponses le teacher jugeait presque bonnes. C'est la knowledge distillation au sens d'origine, celle de [Hinton et ses coauteurs en 2015](https://arxiv.org/abs/1503.02531).

Elle a aidé les variantes taillées dans le modèle complet. Sur mmBERT-small elle n'a presque rien changé : 0,754 de QWK de validation avec distillation contre 0,755 avec les labels seuls.

### Moins de couches ou des couches plus étroites ?

J'ai essayé les deux. Le modèle complet coupé à 11 couches garde 90 millions de paramètres et obtient 0,719 de QWK de validation. mmBERT-small garde les 22 couches en divisant leur largeur par deux : 55 millions de paramètres et 0,754. La profondeur compte ici plus que la largeur. J'ai retenu mmBERT-small pour la variante small.

Sous 6 couches la qualité plafonne : 4 ou 6 couches donnent le même résultat. La variante tiny s'arrête à 6.

### Jusqu'où compresser les poids ?

La quantization stocke chaque poids sur moins de bits. En 8 bits le modèle complet passe de 649 à 362 Mo et rend la même décision de routage que l'original pour 99,2 % des prompts de validation. En 4 bits il descend à 208 Mo mais cette part tombe à 89 % : j'ai écarté ce format.

### Laquelle choisir ?

La variante small est le meilleur rendement : elle passe de 307 à 55 millions de paramètres pour 0,059 de QWK de test en moins. Je l'ai entraînée avec trois seeds : son QWK de test vaut 0,649 ± 0,002. C'est celle que je déploie le plus souvent, y compris sur des machines Azure sans GPU quand le besoin se présente. La variante tiny perd davantage et ne se justifie que si chaque mégaoctet compte. Les latences de chaque variante sont mesurées dans un prochain épisode.

## 9. Construire le sien

La méthode tient en six étapes. Voici ce que chacune m'a coûté.

| Étape            | Ce qu'elle produit                           | Ce qu'elle m'a coûté                           |
| ---------------- | -------------------------------------------- | ---------------------------------------------- |
| Écrire la grille | Les décisions à prédire et leurs définitions | Plusieurs réécritures et un banc de 85 prompts |
| Choisir le juge  | Un LLM qui applique la grille                | Sept configurations comparées sur ce banc      |
| Annoter          | 115 000 prompts avec leurs labels            | Environ 45 $ de GPU                            |
| Découper         | Un test étanche de 10 000 prompts            | Un filtre anti-fuite                           |
| Entraîner        | Le modèle complet                            | 3 h sur un Mac                                 |
| Réduire          | Trois variantes plus légères                 | Quelques heures de plus                        |

Le calcul pèse peu dans ce total. Le temps est allé à la grille, au banc et à la relecture des labels.

### Que reprendre tel quel ?

Le montage se réutilise : un juge open-weight contraint par un schéma JSON, un encodeur multilingue, une tête à plusieurs sorties et une loss qui les additionne. Le [modèle publié](https://huggingface.co/scombat/s1d1-router) peut servir de point de départ ou de teacher pour un student plus petit.

### Que refaire pour soi ?

- **Les décisions.** Les miennes sont la complexité, la tâche et le besoin d'outils. Un autre usage en demandera d'autres : une langue, un niveau de confidentialité, un domaine métier.
- **Les tâches.** Mes 19 tâches décrivent des conversations publiques (section 7). Une liste tirée de ses propres demandes sera plus courte et plus utile.
- **Le corpus.** Des prompts réels de son usage valent mieux que mes six sources. Il faut prévoir dès le départ le suréchantillonnage des cas rares (section 4). Je conserve depuis des mois les prompts de mon travail quotidien. Je compte les annoter à la main et les réserver au réentraînement de S1D1.
- **Le banc.** Mon banc de 85 prompts annotés avec soin a suffi à départager mes juges. Je conseille d'écrire le sien avant de choisir le juge.
- **La relecture.** Relire soi-même quelques centaines de labels montre où la grille est floue. C'est là que j'ai le plus appris sur la mienne.

### Ce que ce modèle ne dit pas encore

S1D1 reproduit le jugement de son teacher à 81 % sur la complexité et à 86 % sur la tâche. A-t-il appris la grille ou la manière dont Gemma 4 l'interprète ? Répondre demande une référence construite à part du corpus d'entraînement et d'autres approches à lui comparer. C'est l'objet du prochain épisode.
