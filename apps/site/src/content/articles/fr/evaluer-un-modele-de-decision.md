---
title: "Évaluer un modèle de décision : qui juge le juge ?"
description: "Évaluer un jugement plutôt qu'une réponse : construction d'un benchmark reproductible, consensus entre juges, baselines, QWK et intervalles de confiance appliqués à S1D1."
date: 2026-12-17
tags: [routage-modeles, inference, llm, classification, benchmarks, open-source]
dossier: s1d1-decider-avant-d-inferer
episode: 3
seoTitle: Évaluer un modèle de décision
draft: false
---

Dans le post précédent nous avions gardé une réserve : toutes ses mesures comparaient S1D1 à Gemma 4, le juge qui a annoté son corpus. Un bon score nous dit juste que l'élève imite son enseignant. Il ne dit pas que le LLM-as-judge a raison, ni que le modèle distillé a appris la grille plutôt que les habitudes de celui qui la lit.

J'ai d'abord cherché la réponse ailleurs, sur un benchmark publié où d'autres routeurs rapportent déjà leurs chiffres. S1D1 y a obtenu des résultats décevants. Puis un témoin ajouté par précaution, la longueur du prompt en caractères, a fait aussi bien que lui et mieux que le routeur de référence sur deux jeux de questions sur trois. C'était donc la mesure qu'il fallait interroger. Un benchmark publié avec un outil mesure d'abord ce que cet outil sait faire, pas forcément la question que se pose celui qui s'y compare.

Ici, nous allons aborder la conception de notre benchmark : [s1d1-bench](https://github.com/scombat/s1d1-bench). Nous verrons ensuite la méthode que j'en retire pour évaluer un modèle de décision, un classifieur ou un LLM utilisé comme juge. S1D1 prédit aussi la tâche et le besoin d'outils d'un prompt : cet article s'en tient à l'évaluation de la complexité.

## 1. Mesure-t-on la bonne chose ?

Pour comparer S1D1 à d'autres routeurs, il fallait un benchmark dont les données sont livrées, dont le routeur de référence s'exécute sans clé d'API et dont les résultats sont publiés en chiffres. Un seul remplissait toutes les conditions : l'évaluation de [RouteLLM](https://arxiv.org/abs/2406.18665).

J'en avais retenu d'autres au départ mais RouterBench ne se rejoue plus : le jeu publié n'est plus celui de l'article et les résultats de ses routeurs n'existent qu'en figures. RouterArena accepte des soumissions, mais chacune demande des appels payants à des LLM.

### Que mesure RouteLLM ?

RouteLLM oppose deux modèles, GPT-4 et Mixtral 8x7B, sur trois jeux de questions : MT-Bench, GSM8K et MMLU. Un routeur donne un score à chaque question et les questions aux scores les plus hauts partent vers GPT-4.

Prenons cent questions. Si Mixtral en réussit 60 et GPT-4 80, l'écart à récupérer vaut 20 points. Un routeur qui envoie la moitié des questions à GPT-4 et atteint 75 a récupéré les trois quarts de cet écart. La mesure du benchmark, l'APGR (_average performance gap recovered_), fait la moyenne de cette part récupérée quand on fait varier la proportion d'appels à GPT-4. Un routeur qui tire au hasard obtient 0,5.

### Reproduire avant de se mesurer

Avant d'y faire passer S1D1, j'ai rejoué le routeur BERT que RouteLLM publie. Les neuf chiffres de l'article sont retrouvés au centième près. Sans cette étape, un mauvais résultat de S1D1 aurait pu venir de mon montage ou d'une erreur dans le bench.

### Que donne S1D1 ?

| Routeur            | MT-Bench (72 questions) | GSM8K (1 307) | MMLU (14 037) |
| ------------------ | ----------------------- | ------------- | ------------- |
| Hasard             | 0,507                   | 0,507         | 0,501         |
| Longueur du prompt | 0,556                   | 0,598         | 0,583         |
| BERT de RouteLLM   | 0,751                   | 0,531         | 0,572         |
| S1D1               | 0,401                   | 0,539         | 0,593         |

La ligne « Longueur du prompt » est un témoin que RouteLLM ne prévoit pas : son score est le nombre de caractères de la question. Sur GSM8K et MMLU ce témoin dépasse le routeur entraîné de RouteLLM et S1D1 ne s'en distingue pas vraiment. Sans lui, 0,593 sur MMLU aurait eu l'air d'un succès.

### Complexité ou préférence ?

Le seul résultat net du tableau est celui du BERT de RouteLLM sur MT-Bench. Ce routeur est entraîné sur des comparaisons entre GPT-4 et Mixtral et c'est exactement la question que pose le benchmark : sur cette question, GPT-4 fait-il mieux que Mixtral ?

Sur GSM8K et MMLU le routeur de RouteLLM retombe à 0,531 et 0,572, sous la longueur du prompt. Ses données d'entraînement ressemblent davantage aux questions de MT-Bench qu'à celles des deux autres jeux : il réussit mieux l'examen qui ressemble à ses révisions.

S1D1 répond à une autre question : quel effort demande la réponse ? Les deux divergent souvent. Sur MT-Bench, l'avantage de GPT-4 se concentre sur des énoncés de mathématiques courts mais piégeux, que S1D1 note bas (0,24 en moyenne). À l'inverse il note haut des dissertations longues à écrire (jusqu'à 0,63), que Mixtral réussit aussi bien que GPT-4.

Ce benchmark mesure une préférence entre deux modèles, en anglais. Il ne mesure pas la complexité d'un prompt. Il me fallait un benchmark construit pour cette question.

## 2. Qui décide de la bonne réponse ?

La complexité d'un prompt n'existe pas dans la nature : c'est une convention, écrite dans la grille de l'article précédent. La seule vérité disponible est donc le jugement de ceux qui appliquent cette grille.

### Un seul juge ne suffit pas

Gemma 4 a annoté le corpus d'entraînement. Si la référence du benchmark venait de lui seul, un bon score voudrait dire « S1D1 imite Gemma 4 », ce que nous avons déjà vu ensemble précédemment. Un juge a aussi ses habitudes de lecture : il peut pencher systématiquement vers le palier du dessus ou du dessous et rien dans ses propres labels ne permet de le voir.

### Alors comment construire un consensus ?

La référence vient de trois juges à poids ouverts, exécutés en local : Gemma 4 31B, Qwen3.8 27B et gpt-oss-20b. Tous reçoivent la même grille mot pour mot, à température 0, avec une révision figée et un raisonnement plafonné à 512 tokens. Ils ne voient que le prompt : ni sa source, ni sa langue, ni le palier visé.

J'ai écarté les modèles accessibles par API de cette base. Ils changent sans prévenir (nouvelle version servie sous le même nom, optimisation du service, cache des réponses etc) et un chiffre publié doit pouvoir être rejoué par qui le souhaite, de façon fiable.

### La médiane à la rescousse !

Prenons un prompt que les trois juges classent `low`, `medium` et `high`. La médiane retient le vote du milieu, `medium`. Si le troisième juge avait répondu `expert`, elle n'aurait pas bougé. Une moyenne aurait glissé vers le haut et elle suppose en plus que l'écart entre deux paliers voisins est partout le même, ce que notre grille ne dit pas.

Chaque prompt du benchmark existe en quatre langues. Notre grille précise qu'un prompt traduit reçoit les mêmes labels que l'original. Un prompt reçoit donc douze votes, 3 juges x 4 langues et sa référence est la médiane des douze. Avec douze votes le milieu tombe entre deux d'entre eux : la règle prend la moyenne de leurs rangs, arrondie vers le bas. Deux votes voisins donnent donc le plus bas des deux. Un juge qui ne rend aucun label lisible s'abstient et son vote sort de la médiane. Si plus de la moitié des votes manquent, le prompt reste sans palier.

### Et le biais du teacher ?

Gemma 4 reste l'un des trois juges, puisqu'il applique bien la grille. Trois garde-fous l'encadrent :

- il n'est jamais seul ;
- chaque résultat de S1D1 est donné deux fois, contre la médiane des trois juges et contre celle des deux autres ;
- son propre accord avec les deux autres juges est publié comme celui de n'importe quel juge.

Si S1D1 avait appris les habitudes de Gemma 4 plutôt que la grille, son score devrait chuter dès que Gemma 4 sort de la référence. La partie 7 fait ce test et précise ce qu'il permet de conclure.

## 3. Construire un jeu d'évaluation

Le jeu `base-v1` compte 90 prompts de base, 80 échantillonnés et 10 écrits à la main, chacun en quatre langues, soit 360 prompts. Quatre choix l'ont façonné.

### Des prompts que le modèle n'a jamais vus

Comme chacun le sait, un prompt présent dans le corpus d'entraînement fausse la mesure. Les prompts viennent donc de trois jeux publics sous licence permissive : Dolly-15k pour le bas de l'échelle, OASST2 pour le milieu et Arena-Hard pour le haut. Une liste d'exclusion retire tout prompt du corpus de S1D1. Elle est publiée sous forme de hachages, sans le texte des prompts. Un hachage ne repère que les copies exactes : une paraphrase ou une traduction d'un prompt vu à l'entraînement passerait ce filtre.

Tous ces prompts ont été écrits par des humains. Un jeu généré par un modèle mesurerait la grille sur des demandes que personne n'a faites.

### Un échantillonnage par strates

Un échantillon pris au hasard dans ce vivier suit la distribution réelle : les prompts difficiles y sont rares. Sur 90 prompts, il en resterait trop peu en haut de l'échelle pour mesurer quoi que ce soit.

L'échantillonnage est donc stratifié. Un juge local, Qwen3.8, trie d'abord quelques centaines de candidats. Ce n'est pas Gemma 4, pour ne pas cumuler ses biais avec ceux de l'entraînement. Une sélection aléatoire à graine fixe prend ensuite 20 prompts par palier, de `trivial` à `high`, avec un quota de prompts qui demandent des outils.

Je n'ai pas choisi de prompt ! Le seul geste manuel que j'ai fait est un veto limité à deux cas : deux prompts du même gabarit et un prompt que la traduction dénaturerait, comme une question de grammaire anglaise. J'ai par ailleurs noté chaque retrait avec sa raison.

### Les cas rares, écrits à la main

Le vivier ne contient presque aucun prompt `expert`. J'en ai écrit dix à la main en mathématiques, en systèmes concurrents, en pharmacologie clinique, en droit des données ou en cryptographie. Ils portent une marque d'origine dans les métadonnées et chaque résultat peut être relu sans eux.

Le tri préalable et mes dix prompts servent à remplir chaque palier de candidats, pas à fixer la référence. Le palier d'un prompt est celui que lui donne la médiane des juges, calculée après coup :

| Palier de la référence | Prompts (sur 360) |
| ---------------------- | ----------------- |
| `trivial`              | 68                |
| `low`                  | 116               |
| `medium`               | 116               |
| `high`                 | 52                |
| `expert`               | 8                 |

### Pourquoi quatre langues ?

Chaque prompt est traduit en français, en russe et en chinois. Les quatre versions ont le même contenu : un écart de score entre deux langues vient alors de la langue ou de ce que la traduction a déplacé dans la demande, le sujet restant le même.

La traduction est faite par Qwen3.8 avec une consigne fixe et publiée. Elle est ensuite contrôlée :

- j'ai relu les 90 traductions françaises en entier ;
- pour le russe et le chinois, un contrôle automatique vérifie la structure, un juge vérifie que la tâche reste la même et un second que la demande n'a rien gagné ni perdu ;
- pour les prompts d'Arena-Hard, les traductions publiées par Google servent de témoin.

La sortie du modèle n'est jamais retouchée. Une correction humaine vit dans un fichier à part, avec son auteur et sa raison.

## 4. À partir de quand un score est-il bon ?

Pour lire un score il faut une mesure adaptée et deux repères : le plancher que donne un témoin qui ne lit pas le prompt et le plafond que donne l'accord des juges entre eux.

### Pourquoi ne pas compter les bonnes réponses ?

Prenons deux classifieurs qui se trompent chacun une fois sur un prompt `low`. Le premier répond `medium`, le second `expert`. La part de paliers exacts leur donne la même note, alors que la seconde erreur enverrait une question simple vers le modèle le plus cher.

Le QWK (_quadratic weighted kappa_ ou kappa pondéré quadratique) répond à ce défaut. Il pénalise une erreur selon le carré de sa distance : un palier d'écart coûte 1, deux coûtent 4, trois coûtent 9. Il retire aussi l'accord attendu par hasard, calculé comme si le classifieur et la référence répartissaient leurs paliers indépendamment l'un de l'autre. Il vaut 1 pour un accord parfait et 0 pour un accord dû au hasard. Un accord pire que le hasard le rend négatif.

$$
\kappa = 1 - \frac{\sum_{i,j} w_{ij}\, O_{ij}}{\sum_{i,j} w_{ij}\, E_{ij}}, \qquad w_{ij} = \frac{(i-j)^2}{(k-1)^2}
$$

O compte les prompts classés au palier i par la référence et au palier j par le classifieur. E est le même tableau tel que le hasard le remplirait et k vaut 5, le nombre de paliers.

### Le plancher : trois témoins

Trois témoins, qui ne sont pas des modèles, passent sur les mêmes prompts :

| Témoin    | Ce qu'il fait                        | QWK            | Paliers exacts |
| --------- | ------------------------------------ | -------------- | -------------- |
| Hasard    | Tire un palier au sort (dix essais)  | −0,028 à 0,049 | 13,9 à 23,3 %  |
| Constante | Répond `low` partout                 | 0,000          | 32,2 %         |
| Longueur  | Classe selon le nombre de caractères | 0,543          | 39,4 %         |

La constante montre pourquoi la part de paliers exacts trompe : répondre `low` à tout donne raison une fois sur trois, pour un QWK nul.

Le témoin de longueur range les prompts de chaque langue en dix déciles selon leur nombre de caractères. Les deux premiers déciles vont à `trivial`, les trois suivants à `low`, les trois suivants à `medium`, le neuvième à `high` et le dixième à `expert`. C'est le plancher que je retiens. Un classifieur qui ne fait pas mieux que 0,543 ne montre pas, sur ce benchmark, une meilleure fidélité à la grille que la règle « un prompt long est plus difficile ».

### Où est le plafond ?

Les juges ne sont pas d'accord entre eux et leur désaccord donne la mesure de ce qu'on peut attendre d'un classifieur. Chaque juge est noté contre la médiane des deux autres :

![QWK de chaque juge contre la médiane des deux autres, avec son intervalle de confiance : Gemma 4 31B à 0,827, Qwen3.8 27B à 0,794, gpt-oss-20b à 0,702 et leur moyenne à 0,774.](./evaluer-un-modele-de-decision/plafond-juges.svg "Source : s1d1-bench, rapport base-v1 (tables/ceiling.csv). IC à 95 % sur 1 000 rééchantillonnages des 90 prompts de base")

Le plafond vaut donc 0,774. C'est un repère expérimental : un classifieur peut le dépasser en reproduisant le consensus des juges. Les deux chiffres ne se mesurent d'ailleurs pas contre la même référence : un juge est noté contre la médiane des deux autres, un classifieur contre la médiane des trois.

Un score se lit à côté de ces deux repères, 0,543 et 0,774.

## 5. Mesurer l'incertitude

Les 90 prompts de base sont un petit échantillon. Avec quatre-vingt-dix autres, le même classifieur aurait obtenu un autre score. Il faut donc dire de combien.

### Que vaut un score sur 90 prompts ?

Le bootstrap répond sans imposer de loi de probabilité au score. On tire 90 prompts au hasard parmi les 90, avec remise : certains sortent deux fois, d'autres pas du tout. On recalcule le QWK sur cet échantillon et on recommence mille fois. L'intervalle qui contient 95 % des mille valeurs est l'intervalle de confiance.

Pour S1D1, le résultat s'écrit 0,807 [0,734 ; 0,852].

Le rééchantillonnage porte sur les 90 prompts de base et non sur les 360 versions. Les quatre traductions d'un même prompt ne sont pas indépendantes : les tirer séparément ferait croire à quatre fois plus de données et donnerait un intervalle trop étroit.

### Comment comparer deux classifieurs ?

Certains échantillons sont plus difficiles que d'autres et ils le sont pour les deux classifieurs à la fois : leurs scores montent et descendent ensemble.

La comparaison dite appariée en tient compte : elle confronte les deux classifieurs sur les mêmes prompts, paire par paire. Sur chacun des mille échantillons, on calcule le QWK des deux classifieurs et on garde leur différence. L'intervalle porte alors sur l'écart lui-même. Entre S1D1 et le témoin de longueur, cet écart vaut 0,264 [0,159 ; 0,383] : il ne contient pas zéro.

### La règle des deux sigma

Il reste une source de bruit : l'entraînement lui-même. Deux entraînements identiques à la graine près donnent deux modèles un peu différents, donc deux scores un peu différents. J'ai mesuré cette variation sur trois graines : le QWK bouge d'environ 0,005 d'un entraînement à l'autre. Cette valeur est l'écart-type du score, noté σ (sigma). Trois entraînements n'en donnent qu'une estimation grossière. Un écart plus petit que ce bruit entre deux classifieurs peut venir du seul hasard de l'entraînement.

La règle des deux sigma fixe la marge à prendre sur ce bruit. C'est un critère prudent, propre à ce protocole. Je l'ai déterminée avant de traiter les résultats. D'après moi nous pouvons alors écrire « meilleur que » seulement si deux conditions sont réunies :

1. l'intervalle de l'écart apparié ne contient pas zéro ;
2. sa borne la plus proche de zéro dépasse 2 σ, soit 0,010.

![Écart de QWK entre S1D1 full et cinq candidats, avec son intervalle de confiance et le seuil de 2 σ à 0,010. Le témoin de longueur et S1D1 tiny passent la règle. S1D1 compact, S1D1 small et le LLM de 4 milliards de paramètres ne la passent pas.](./evaluer-un-modele-de-decision/ecarts-apparies.svg "Source : s1d1-bench, rapport base-v1 (tables/paired.csv). Écart apparié sur 1 000 rééchantillonnages des 90 prompts de base, σ = 0,005")

La ligne de S1D1 compact montre l'intérêt de la seconde condition. L'intervalle exclut zéro, mais sa borne basse, 0,009, reste sous 0,010. Un autre entraînement de la même variante pourrait effacer l'écart.

## 6. Les résultats

Sur 360 prompts, soit 90 prompts de base en quatre langues, S1D1 full s'accorde avec la médiane des trois juges à un QWK de 0,807 [0,734 ; 0,852]. Le plafond entre juges vaut 0,774 et le témoin de longueur 0,543. Les deux variantes de S1D1 du tableau, full et small, sont quantifiées en int8.

| Classifieur                                    | QWK [IC à 95 %]        | Paliers exacts |
| ---------------------------------------------- | ---------------------- | -------------- |
| S1D1 full                                      | 0,807 [0,734 ; 0,852]  | 65,6 %         |
| LLM de 4 milliards de paramètres (Gemma 4 E4B) | 0,789 [0,698 ; 0,853]  | 54,5 %         |
| _Plafond : moyenne des trois juges_            | 0,774 [0,718 ; 0,815]  | 60,0 %         |
| S1D1 small                                     | 0,772 [0,700 ; 0,822]  | 65,0 %         |
| _Plancher : longueur du prompt_                | 0,543 [0,424 ; 0,647]  | 39,4 %         |
| Laya english                                   | 0,405 [0,314 ; 0,490]  | 31,1 %         |
| NVIDIA (90 prompts anglais)                    | 0,311 [0,209 ; 0,415]  | 26,7 %         |
| BERT de RouteLLM                               | 0,278 [0,132 ; 0,408]  | 38,1 %         |
| Laya multilingual                              | 0,119 [−0,040 ; 0,264] | 27,8 %         |
| Heuristique de LiteLLM                         | 0,089 [0,026 ; 0,172]  | 34,2 %         |

![QWK de quatre classifieurs avec leur intervalle de confiance : S1D1 full à 0,807, le LLM de 4 milliards de paramètres à 0,789, S1D1 small à 0,772 et Laya english à 0,405. Deux lignes marquent le plafond à 0,774 et le plancher à 0,543.](./evaluer-un-modele-de-decision/resultats.svg "Source : s1d1-bench, rapport base-v1. 360 prompts, IC à 95 % sur 1 000 rééchantillonnages des 90 prompts de base")

### S1D1 au niveau des juges

L'intervalle de S1D1 contient le plafond. S1D1 se tient donc au niveau d'accord des juges. Il se distingue en revanche du témoin de longueur et la règle des deux sigma passe.

La variante small, plus de cinq fois plus légère, n'est pas séparée de la variante full. C'est celle que je déploie le plus souvent et le benchmark ne donne pas de raison d'en changer.

### Les autres classifieurs

Aucun n'a été entraîné ni réglé pour cette grille. Chacun est lu tel qu'il est publié et cette lecture a ses limites :

- **Laya** et **l'heuristique de LiteLLM** sont les deux classifieurs que LiteLLM propose pour son routage automatique. Leurs quatre niveaux sont traduits nom pour nom vers les paliers de la grille.
- **Le BERT de RouteLLM** prédit la probabilité que GPT-4 batte Mixtral, pas un palier. Son score est découpé en cinq tranches égales.
- **Le classifieur de NVIDIA** ne lit que l'anglais. Il est mesuré sur les 90 prompts anglais, où S1D1 obtient 0,840.

Ces classifieurs restent sous le témoin de longueur, en valeur ponctuelle. L'écart apparié avec S1D1 passe la règle des deux sigma pour chacun. Ce résultat dit qu'ils ne mesurent pas la complexité telle que la grille la définit. Il ne dit pas qu'ils routent mal : RouteLLM, par exemple, répond à une autre question, comme la section 1 l'a montré.

### Un petit LLM fait-il aussi bien ?

Le candidat le plus proche est un LLM de 4 milliards de paramètres à qui l'on donne la grille, comme à un juge, sans raisonnement. Son QWK, calculé sur 356 prompts après quatre abstentions, vaut 0,789 et l'écart avec S1D1, 0,016 [−0,068 ; 0,103], ne passe pas la règle : le benchmark ne les sépare pas. Cela ne prouve pas qu'ils se valent : avec 90 prompts de base, un écart de cette taille reste hors de portée de la mesure.

Ce qui les sépare est le coût de la décision. Les deux sont mesurés sur le même Mac M4 Max, un prompt à la fois, en temps médian. Ce LLM répond en 1,1 seconde par prompt sur GPU et pèse 8,9 Go. S1D1 répond, d'après nos essais, en 9,1 millisecondes sur CPU et pèse 310 Mo. 🎉

## 7. Ce que les moyennes cachent

Un QWK global résume 360 prompts en un nombre. Quatre découpages montrent ce qu'il lisse.

### Le modèle tient-il dans les quatre langues ?

| Langue   | QWK de S1D1 |
| -------- | ----------- |
| Anglais  | 0,840       |
| Français | 0,802       |
| Russe    | 0,793       |
| Chinois  | 0,787       |

Ces valeurs sont ponctuelles : les intervalles des quatre langues se recouvrent. S1D1 perd peu hors de l'anglais alors que l'heuristique de LiteLLM passe de 0,205 en anglais à un score compris entre 0,044 et 0,061 ailleurs : ses listes de mots-clés sont anglaises.

Le jeu apparié permet une mesure plus fine. Pour 34 % des prompts de base, S1D1 change de palier entre deux langues, d'un cran en moyenne. Le juge Gemma 4 lui-même en change pour 25 %. Une traduction déplace donc aussi le jugement d'un LLM et S1D1 y est un peu plus sensible.

### La distribution des prédictions

L'heuristique de LiteLLM répond `low` sur 93 % des prompts. Sa part de paliers exacts, 34,2 %, se lit à côté de celle du témoin qui répond `low` partout, 32,2 %. Regarder la distribution des prédictions évite de prendre une constante pour un classifieur.

### Les erreurs, palier par palier

![Erreur signée moyenne de S1D1 full selon le palier de la référence : +0,49 palier sur trivial, +0,09 sur low, −0,25 sur medium, −0,38 sur high et −1,00 sur expert.](./evaluer-un-modele-de-decision/erreurs-par-palier.svg "Source : s1d1-bench, rapport base-v1 (tables/by_tier.csv). S1D1 full, 360 prompts")

S1D1 resserre l'échelle vers son milieu : il surestime les prompts triviaux et sous-estime les plus difficiles. Il ne prédit jamais `expert`, comme je vous l'annonçais dès l'article précédent. Sur les huit prompts que les juges y placent, soit deux prompts de base dans leurs quatre langues, il répond `high`, un cran en dessous. Pour un routage c'est l'erreur la moins coûteuse : le prompt part tout de même vers un modèle du haut de la gamme.

Avec huit prompts, le palier `expert` reste la partie la moins mesurée du benchmark. J'espère réunir dans un futur proche des prompts `expert` réels, tirés de l'usage plutôt qu'écrits à la main, pour améliorer le modèle et revoir notre benchmark.

### S1D1 a-t-il appris la grille ou son juge ?

Quand Gemma 4 sort de la référence, le score de S1D1 baisse peu :

| Classifieur                                    | Avec Gemma 4          | Sans Gemma 4          |
| ---------------------------------------------- | --------------------- | --------------------- |
| S1D1 full                                      | 0,807 [0,734 ; 0,852] | 0,785 [0,713 ; 0,834] |
| S1D1 small                                     | 0,772 [0,700 ; 0,822] | 0,736 [0,664 ; 0,789] |
| LLM de 4 milliards de paramètres (Gemma 4 E4B) | 0,789 [0,698 ; 0,853] | 0,713 [0,628 ; 0,774] |

S1D1 full perd 0,022 point de QWK contre deux juges qui n'ont jamais annoté son corpus. Le petit LLM de la famille Gemma en perd 0,076. Retirer Gemma 4 change aussi la référence : 20 des 90 prompts de base changent de palier, dont 18 vers le bas. Le palier `high` passe de 52 à 28 prompts et `expert` de 8 à 0. Cette nouvelle répartition peut avantager S1D1, qui sous-estime les prompts les plus difficiles et ne prédit jamais `expert`. La baisse de 0,022 mesure donc la sensibilité du score à un changement de référence, pas directement le biais hérité de l'enseignant. Les intervalles se recouvrent et je n'en tire pas de classement. La lecture que j'en fais est plus modeste : le score de S1D1 tient encore quand son enseignant quitte la salle, sans que ce seul test suffise à écarter un biais hérité.

## 8. Un benchmark que chacun peut rejouer

Un chiffre que personne ne peut refaire reste une affirmation. [s1d1-bench](https://github.com/scombat/s1d1-bench) publie donc les prompts, les votes des juges, les prédictions de chaque classifieur, les résultats et le code qui produit le rapport. Le code est sous licence Apache-2.0, les données sous CC-BY-4.0 ou la licence de leur source. À chaque pull request, la CI du dépôt rejoue les tests et valide chaque dossier de juge et de classifieur déposé.

### Comment est-il construit ?

Tout repose sur des fichiers. Un juge est un dossier : ses labels et un en-tête qui dit quel modèle a jugé, à quelle révision, avec quelle consigne. Un classifieur est un dossier au même format. Chaque étape est une commande :

1. `bench pool` et `bench draw` construisent le vivier et tirent les prompts par strate.
2. `bench translate` et `bench check` traduisent et contrôlent les traductions.
3. `bench judge` fait juger les prompts par un modèle local.
4. `bench classify` fait passer un classifieur ou un témoin.
5. `bench run` réunit juges et classifieurs dans une seule table, une ligne par prompt.
6. `bench report` écrit le rapport, ses tableaux et ses figures.

### Qu'est-ce qui le rend rejouable ?

Les juges sont des modèles à poids ouverts, à température 0 et à révision figée : leurs réponses sont stables, sans garantie d'un texte identique d'une machine à l'autre. Le rapport, lui, se régénère à l'octet près à partir des fichiers publiés. La sélection des prompts a une graine fixe. Un fichier de juge publié ne se modifie jamais. Une correction est un nouveau fichier avec son auteur et l'original reste.

### Ajouter un juge ou un classifieur

Un juge ou un classifieur de plus est un dossier de plus, donc une colonne de plus dans la table. Rien n'est relancé pour les autres. Un classifieur se branche par un adaptateur : huit existent, dont ceux de S1D1, Laya, LiteLLM, RouteLLM et NVIDIA.

Un juge peut aussi être un modèle par API ou une personne, dans le même format. Son dossier est alors marqué comme non rejouable et il reste hors du chiffre principal.

## 9. Ce que nous n'avons toujours pas mesuré

Ce benchmark mesure une chose : la fidélité d'un classifieur à la grille, telle que trois juges l'appliquent. Il laisse quatre questions ouvertes.

- **La grille elle-même.** Un prompt classé `low` est-il vraiment bien servi par un petit modèle ? Tous nos juges, ceux de cet article comme ceux du précédent, notent le prompt. Pour le savoir il faudrait un benchmark qui juge les réponses des modèles.
- **Les gains du routage.** Le passage d'un score à un modèle appartient à chaque déploiement, avec son catalogue, ses prix et ses usages. L'économie réalisée et la qualité conservée ne se lisent que là. Dans un premier relevé, limité à mon usage et encore préliminaire, 76 % des requêtes ont été réparties sur des modèles moins chers que le plus capable. La dépense est jusqu'à 66 % inférieure à l'estimation du même trafic envoyé en entier à ce dernier (au tarif constaté sur ce modèle). La qualité des réponses n'y est pas mesurée.
- **La distribution réelle.** Le jeu est construit par strates et fait de prompts isolés, sans l'historique de la session dont ils viennent. Ce contexte restera hors du benchmark : S1D1 classe un message seul.
- **Les autres langues.** Quatre langues sont couvertes ici, sur les 138 que S1D1 lit.

La méthode, elle, se transporte à tout modèle qui imite un jugement : vérifier ce que mesure le benchmark existant, bâtir la référence sur plusieurs juges, poser un plancher et un plafond, donner un intervalle à chaque chiffre et fixer à l'avance la règle qui autorise à écrire « meilleur que ».

Pour mesurer ce que le routage rapporte, il faut un déploiement. Le prochain épisode présente le serveur qui le rend possible : tantive.
