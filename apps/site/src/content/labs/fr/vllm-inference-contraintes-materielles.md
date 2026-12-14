---
title: L'inférence et ses contraintes matérielles
description: "Pourquoi le prefill bute sur la puissance de calcul et le decode
  sur la bande passante mémoire : le roofline model appliqué à vLLM, puis
  confronté à une mesure sur une NVIDIA A10G."
date: 2026-12-14
tags: [vllm, inference, optimisation-inference, llm, gpu]
dossier: vllm-optimisation-production
episode: 2
draft: false
---

Le [premier article](/labs/vllm-architecture-methodologie/) a posé le cadre de notre lab : ce que fait vLLM, le protocole de mesure et les métriques qu'on va suivre (TTFT, TPOT, goodput). Il restait à lancer une première mesure et à voir comment la lire.

Tout d'abord : pourquoi un serveur vLLM sature-t-il et où ça ?
La réponse tient en une idée : une requête passe par deux phases qui ne sollicitent pas le GPU de la même façon : le prefill est limité par la puissance de calcul, le decode par la bande passante mémoire.

On commence par la théorie : le parcours d'une requête, ce que coûtent le prefill et le decode, puis le roofline model, qui va nous permettre de prédire où se trouve la limite avant de mesurer. Chaque prédiction sera ensuite confrontée à une mesure réelle, sur une NVIDIA A10G avec Qwen2.5-1.5B.

## Anatomie d'une requête d'inférence

Suivons le parcours d'une requête dans vLLM : le client envoie son prompt à l'API. Le texte est découpé en tokens, puis le scheduler place la requête dans le prochain batch. Le GPU exécute le modèle, chaque token produit est retransformé en texte (détokenization) et renvoyé au client (en streaming).

```mermaid
flowchart TB
  accTitle: Parcours d'une requête dans vLLM
  A[Client] -->|HTTP| B[API]
  B --> C[Tokenization]
  C --> D[Queue du scheduler]
  D --> E[Prefill]:::key
  E --> F[Decode, un token par pas]:::key
  F --> G[Détokenization]
  G -->|streaming| H[Client]
```

Ces étapes ne pèsent pas toutes la même chose ! Le transport HTTP et la tokenization se comptent en microsecondes ou en millisecondes. Le plus long se passe presque entièrement sur le GPU, dans les forward pass du modèle.

Une forward pass fait deux choses :

- elle lit tous les poids du modèle depuis la mémoire du GPU ;
- elle effectue environ $2N$ opérations par token traité ($N$ étant le nombre de paramètres[^1] ; pour Qwen2.5-1.5B, $N$ vaut 1,54 milliard).

Chaque token coûte donc environ 3 milliards d'opérations et chaque passe relit 3,08 Go de poids en BF16.

Les métriques du premier article prennent ici leur sens. Le TTFT additionne quatre temps :

- le transport réseau ;
- la tokenization ;
- l'attente dans la queue du scheduler ;
- et enfin le prefill.

C'est l'équivalent du TTFB d'une réponse HTTP en streaming. Le TPOT et l'ITL mesurent ensuite le decode, l'intervalle entre deux tokens.

Dans notre lab, le bench tourne sur la même machine que le serveur : le réseau ne compte pas et la tokenization reste négligeable. L'attente dans la queue est nulle tant que la charge reste sous la limite du scheduler, mais nous verrons qu'elle peut tout dominer une fois cette limite dépassée. En production, le réseau, le load balancer et la tokenization de longs prompts s'ajoutent : nos chiffres sont un plancher idéal, non représentatif du monde réel.

## Tokenization, prefill et decode

Avant d'entrer dans le modèle, le texte devient une suite d'entiers : les tokens. Un token vaut environ 0,75 mot en anglais, souvent moins en français[^2]. Nos payloads se décrivent donc ainsi : 2 000 tokens en entrée pour le payload prefill, 1 000 tokens en sortie pour le payload decode.

Le prefill traite le prompt. Tous ses tokens passent dans une seule forward pass, en parallèle (c.-à-d. un seul gros produit matriciel sur tout le prompt). Elle remplit le KV cache et produit le premier token de la réponse. Son coût croît avec la longueur du prompt.

La phase de decode produit la réponse, un token par forward pass et par requête. Chaque token dépend du précédent : impossible donc de paralléliser à l'intérieur d'une requête. Nous pouvons en revanche regrouper plusieurs requêtes dans la même passe : c'est le batching.

> [!tip] Pour un dev
> Le decode est une boucle dont chaque itération dépend de la précédente. Le batching joue le même rôle qu'un batch de requêtes SQL : on amortit une lecture coûteuse, ici celle de tous les poids, sur plusieurs requêtes.

Le KV cache garde les clés et les valeurs d'attention de chaque token déjà traité, pour ne pas les recalculer à chaque pas. Le troisième article lui sera consacré. Retenons ici un chiffre : sur notre A10G avec Qwen2.5-1.5B, vLLM réserve de la place pour 643 072 tokens de KV cache. Autrement dit, de la mémoïsation : on échange du calcul contre de la mémoire, en capacité comme en bande passante.

Enfin, prefill et decode cohabitent dans le même batch : les prefills des nouvelles requêtes s'intercalent entre les pas de decode des requêtes en cours. vLLM découpe les longs prefills en morceaux (chunked prefill, actif par défaut) pour limiter cette gêne, sans la supprimer[^3].

## FLOPS, bande passante mémoire et arithmetic intensity

Un GPU offre deux ressources qui nous intéressent ici. La première est la puissance de calcul, mesurée en FLOP/s (Floating Point Operations per Second, opérations en virgule flottante par seconde). La seconde est la bande passante mémoire : le nombre d'octets par seconde que le GPU peut transférer entre sa VRAM et ses cœurs de calcul. Il ne faut pas la confondre avec la capacité mémoire, la taille de la VRAM, qui reviendra au troisième article.

> [!tip] Pour un dev
> C'est la distinction CPU-bound / I/O-bound. La puissance de calcul joue le rôle du temps CPU, la bande passante celui du débit de lecture et d'écriture en RAM.

Notre NVIDIA A10G (architecture Ampere) dispose de 24 Go de GDDR6 à 600 Go/s et de 125 TFLOPS en FP16/BF16 dense sur ses Tensor Cores (d'après AWS)[^4].

Pour savoir laquelle des deux ressources limite un calcul, on regarde son arithmetic intensity : le nombre d'opérations faites par octet lu en mémoire, en FLOP/octet. Un `grep` sur un gros fichier fait très peu de travail par octet lu, un encodage vidéo en fait beaucoup.

Appliquons-la à notre modèle. En BF16, ses poids pèsent $1{,}54 \times 10^9 \times 2 \text{ octets} = 3{,}08 \text{ Go}$.

Pour le decode d'une requête, il faut environ $2N$ opérations pour $2N$ octets de poids lus :

$$
i_{\text{decode}} \approx \frac{2N}{2N} = 1 \ \text{FLOP/octet}
$$

Pour le decode de $B$ requêtes groupées, les poids sont lus une seule fois pour tout le batch :

$$
i_{\text{decode}} \approx \frac{2N \cdot B}{2N} = B \ \text{FLOP/octet}
$$

Pour le prefill d'un prompt de 2 000 tokens, chaque poids lu sert 2 000 fois :

$$
i_{\text{prefill}} \approx \frac{2N \times 2\,000}{2N} = 2\,000 \ \text{FLOP/octet}
$$

Ce calcul ne compte que la lecture des poids. Or, à chaque pas de decode, chaque requête relit aussi son KV cache, dont le volume grandit avec le contexte. En notant $M_{kv}$ le KV cache lu par requête et par pas, la formule devient[^5] :

$$
i_{\text{decode}} \approx \frac{2N \cdot B}{2N + B \cdot M_{kv}}
$$

Quand $B \cdot M_{kv}$ devient comparable à $2N$, l'intensité cesse de croître comme $B$ et plafonne vers $2N / M_{kv}$. Chez nous, $M_{kv}$ vaut environ 20 Mo sur le payload decode : l'intensité atteint ≈ 45 FLOP/octet à 64 requêtes (au lieu de 64) et ≈ 96 à 256 requêtes (au lieu de 256). À 256 requêtes, nous relisons déjà plus de KV cache (≈ 5,1 Go) que de poids (3,08 Go).

Reste à comparer ces intensités à celle du GPU. Le point d'équilibre (ridge point) est le rapport entre ses deux ressources, c.-à-d. le ratio où un programme cesse d'attendre la mémoire pour attendre le calcul :

$$
\frac{125 \ \text{TFLOP/s}}{600 \ \text{Go/s}} \approx 208 \ \text{FLOP/octet}
$$

En dessous, la bande passante limite ; au-dessus, le calcul limite. Le decode, entre 1 et une centaine de FLOP/octet, se trouve donc du côté de la mémoire. Le prefill, vers 2 000, du côté du calcul.

## Compute-bound et memory-bound

Avec ces ordres de grandeur, nous pouvons prédire le comportement du serveur avant de lancer la moindre mesure. Voici les prédictions, et ce que le lab a mesuré en face.

|                          | Estimation (a priori)                | Mesure                                    |
| ------------------------ | ------------------------------------ | ----------------------------------------- |
| Decode, 1 requête        | ≈ 5 ms par token                     | 26 ms par token                           |
| Decode, montée en charge | presque gratuite sous le ridge point | débit quasi linéaire jusqu'à 256 requêtes |
| Prefill, 2 000 tokens    | ≈ 50 ms                              | TTFT p95 de 131 ms                        |
| Prefill, saturation      | limitée par le calcul                | ≈ 5,5 req/s, GPU à 90 %, 240 W            |

Le decode d'abord. Chaque token impose de relire les 3,08 Go de poids, ce qui prend au minimum :

$$
t_{\min} = \frac{3{,}08 \ \text{Go}}{600 \ \text{Go/s}} \approx 5 \ \text{ms}
$$

Nous en mesurons 26 à une requête, soit environ 20 % de la bande passante utilisée. La mémoire n'est donc pas encore le vrai frein, quelque chose d'autre domine. Mon hypothèse est le surcoût CPU du mode `--enforce-eager`, que nous avons gardé dans la baseline. Nous la laissons volontairement en suspens : le quatrième article, sur les CUDA graphs, devrait trancher par une mesure.

La prédiction de batching, elle, se vérifie. Tant que l'intensité reste sous le ridge point, ajouter des requêtes au batch ne coûte presque rien, puisque les poids sont lus de toute façon. Le débit passe de 38 à 6 657 tokens/s entre 1 et 256 requêtes, quand le TPOT (le temps entre deux tokens d'une même réponse) ne passe que de 26 à 39 ms.

Le prefill ensuite. Un prompt de 2 000 tokens demande $2\,000 \times 3{,}08 \text{ GFLOP} \approx 6{,}2 \text{ TFLOP}$, soit au mieux :

$$
t_{\text{prefill}} = \frac{6{,}2 \ \text{TFLOP}}{125 \ \text{TFLOP/s}} \approx 50 \ \text{ms}
$$

Nous mesurons un TTFT p95 de 131 ms à une requête[^6]. Sous charge, le prefill sature vers 5,5 requêtes par seconde : environ 11 000 tokens de prompt par seconde, soit ≈ 34 TFLOPS effectifs et 27 % de la puissance de crête. Le GPU est alors utilisé à 90 % et tire 240 W : c'est bien le calcul qui limite.

Un même GPU est donc à la fois sous-utilisé et saturé, selon la phase.
Dit autrement : le decode est I/O-bound et le prefill CPU-bound, sur la même machine et parfois dans le même batch ! C'est ce qui rend intéressant de mélanger les deux phases dans un batch puis, plus tard, dans notre lab, de les séparer sur des GPU différents (disaggregated serving).

## Le roofline model

Le roofline model est un modèle de performance qui donne, pour un matériel donné, la vitesse maximale qu'un calcul peut atteindre selon son arithmetic intensity. Son nom vient de la forme de sa courbe, un toit, et il réunit tout ce qui précède sur un seul graphique[^7] :

- en abscisse, l'arithmetic intensity ;
- en ordonnée, la performance atteignable en FLOP/s ;
- les deux en échelle logarithmique.

Le plafond du GPU y dessine une pente, fixée par la bande passante, puis un plateau, fixé par la puissance de calcul. Les deux se rejoignent au ridge point.

$$
P_{\max}(i) = \min\left(125 \ \text{TFLOP/s},\ i \times 600 \ \text{Go/s}\right)
$$

> [!tip] Pour les tech
> C'est le plafond de débit d'un programme selon son ratio calcul/I/O. Sur la pente, il est I/O-bound ; sur le plateau, CPU-bound. Un point mesuré loin sous la courbe signale un autre frein : overhead logiciel, synchronisation, lancement de kernels.

![Roofline de la NVIDIA A10G, en échelle logarithmique sur les deux axes : la pente de la bande passante rejoint le plateau du calcul au ridge point, vers 208 FLOP/octet. Les points du decode, de 1 à 256 requêtes, restent loin sous la pente ; le point du prefill se place sous le plateau.](./vllm-inference-contraintes-materielles/roofline.svg "Le roofline de l'A10G et nos points mesurés")

Plaçons nos mesures. Chaque point du decode correspond à un palier de charge, placé avec la formule qui tient compte du KV cache. À une requête, il atteint 20 % du plafond, 25 % à 64 requêtes et 36 % à 256 requêtes, pour une intensité de 96 FLOP/octet encore loin du ridge point. Le prefill de 2 000 tokens se place, lui, sous le plateau, à 47 TFLOPS, soit 38 % de la crête.

Le graphique dit deux choses. D'abord, le decode reste loin sous la pente : la bande passante n'est pas le vrai frein, ce qui pointe à nouveau vers le surcoût logiciel. Ensuite, l'écart se resserre quand le batch grossit, signe que ce surcoût par pas pèse de moins en moins une fois réparti sur plus de requêtes.

Ce modèle reste un outil d'ordre de grandeur. Il ignore le calcul de l'attention et les surcoûts de lancement des kernels, et il suppose que chaque donnée n'est lue qu'une fois. Il dit de combien un point se trouve sous la courbe, pas pourquoi.

## Le lab : mise en place, baseline et goulots d'étranglement

Passons à la pratique. Le lab vit dans un dépôt public, [`vllm-lab`](https://github.com/scombat/vllm-lab)[^8], pensé pour être lancé à l'identique par n'importe qui. Il contient un `justfile`, le code commun dans `common/` (génération des payloads, sonde, rapport, graphiques) et un dossier de réglages par article. Pour plus de facilité, chaque mesure tourne dans un job Hugging Face sur une A10G, avec l'image `vllm/vllm-openai:v0.35.0` figée, et les résultats sont écrits dans un bucket.

Une seule commande lance toutes les mesures de l'article :

```bash
just run 02-inference-limits
```

Le principe du lab tient dans le fichier `serve.args` de chaque dossier : les options passées à `vllm serve`. D'un article à l'autre, seul ce fichier change, et son diff dit exactement ce que nous allons tester. Ici, la baseline :

```text
--no-enable-prefix-caching
--enforce-eager
```

Le prefix caching est coupé pour que chaque requête paie son prefill en entier, et le mode eager désactive les CUDA graphs : nous partons de la configuration la plus raw possible. Comme nous l'avons déjà dit, le modèle est un Qwen2.5-1.5B-Instruct, en température 0 : il choisit toujours le token le plus probable, ce qui retire le hasard de l'échantillonnage. Les mêmes prompts produisent ainsi, à peu de chose près, les mêmes réponses d'une mesure à l'autre, et un écart entre deux articles vient du réglage testé, pas du tirage.

Trois payloads sont envoyés par `vllm bench serve`, à des niveaux de 1 à 128 requêtes simultanées (jusqu'à 512 pour le decode : à 128 requêtes, il n'avait toujours pas saturé, avec le GPU à 58 % et le KV cache à 24 %, et une seconde mesure a poussé la charge jusqu'à trouver sa limite)[^9] :

- `prefill` : 2 000 tokens aléatoires en entrée, 100 en sortie ;
- `decode` : 200 tokens en entrée, 1 000 en sortie ;
- `wildchat` : 1 000 vraies premières questions tirées du jeu de données WildChat[^10], avec des réponses de 1 024 tokens, entre les deux extrêmes.

Le goodput compte les requêtes qui respectent notre SLO, c.-à-d. un TTFT sous 1 s et un TPOT sous 50 ms. Pendant chaque palier, une sonde relève toutes les 5 s l'utilisation du GPU, sa consommation et les métriques internes de vLLM (requêtes en cours, occupation du KV cache).

![Latences p95 par palier de concurrence pour les trois payloads, avec les seuils du SLO : le TTFT du prefill franchit 1 s dès 32 requêtes, celui du decode explose à 512.](./vllm-inference-contraintes-materielles/latency.svg "Latences p95 et seuils du SLO")

![Débit en tokens de sortie par seconde selon la concurrence : le decode monte presque linéairement jusqu'à 256 requêtes puis plafonne, le prefill plafonne vers 32 requêtes.](./vllm-inference-contraintes-materielles/throughput.svg "Débit par palier")

![Goodput par palier, c.-à-d. les requêtes par seconde qui respectent le SLO : celui du prefill s'effondre à 32 requêtes, celui du decode tombe à zéro à 512.](./vllm-inference-contraintes-materielles/goodput.svg "Goodput par palier")

Le prefill sature le premier. Jusqu'à 16 requêtes simultanées, le goodput suit la charge et atteint 3,6 req/s. À 32, le TTFT p95 dépasse 1,9 s et le goodput s'effondre à 0,4 req/s, alors que le débit brut plafonne vers 5,5 req/s. Le GPU monte à 90 % et 239 W : il est compute-bound, comme prévu.

Le decode passe à l'échelle jusqu'à 256 requêtes, puis plafonne net. À 512, le débit ne bouge plus (6 630 tokens/s), mais le TTFT p95 bondit à 39,5 s et le goodput tombe à zéro. La limite n'est ni le GPU ni la mémoire, c'est le scheduler : `max_num_seqs` vaut 256 par défaut, donc la moitié des requêtes attend dans la queue. L'attente en file, vue au début de cet article, devient ici le premier poste du TTFT.

WildChat, entre les deux, tient le SLO jusqu'à 128 requêtes : TTFT p95 de 833 ms et 7,8 req/s dans les clous.

Enfin, le KV cache n'a jamais dépassé 48 % d'occupation. La capacité mémoire n'est pas une limite avec un modèle de 1,5 milliard de paramètres : il reste de la place pour bien plus de requêtes. C'est pourquoi nous passerons à un modèle bien plus gros au prochain article !

Reste l'énigme du decode : 26 ms par token à une requête, contre 5 ms en théorie. Elle restera ouverte jusqu'à ce que nous parlions des CUDA graphs.

L'ensemble des mesures, smoke tests compris, a coûté environ 2,20 $ de GPU. Le tableau complet est dans `results/02-inference-limits/summary.md`.

## Conclusion

Une requête d'inférence vit deux vies sur le GPU. Le prefill traite tout le prompt d'un coup et bute sur la puissance de calcul. Le decode produit la réponse token par token et dépend de la bande passante mémoire. Avec trois chiffres, la taille du modèle, la bande passante et la puissance de crête, le roofline model nous a dit de quel côté tombe chaque phase avant la moindre mesure, et nous l'avons confirmé !

Le lab a aussi montré ce que la théorie ne dit pas : la première limite réelle n'était ni le calcul ni la mémoire mais un réglage du scheduler (le `max_num_seqs`). Aussi, le decode tourne à une requête cinq fois plus lentement que son plancher théorique. Donc le hardware fixe le plafond, mais c'est souvent le software qui décide à quelle distance on en reste.

Nos mesures laissent deux questions ouvertes, qui seront traitées dans les deux prochains articles :

- le KV cache, resté sous 48 % d'occupation avec un modèle de 1,5 milliard de paramètres : comment vLLM gère le PagedAttention, et ce qui se passe quand un modèle plus gros le remplit ;
- les 26 ms par token au lieu de 5. Le quatrième article retirera `--enforce-eager` pour mesurer ce que les CUDA graphs changent.

Dans les deux cas, la méthode reste la même : une prédiction, un seul changement dans `serve.args`, et une mesure pour trancher.

[^1]: Deux opérations par paramètre et par token : une multiplication et une addition pour chaque poids, dans les produits matriciels. Le calcul de l'attention s'y ajoute, mais il reste faible pour des contextes de quelques centaines de tokens.

[^2]: Le ratio dépend du tokenizer et de la langue : les vocabulaires sont construits surtout à partir de textes anglais, et un mot français se découpe en général en plus de tokens.

[^3]: Le scheduler fixe un budget de tokens par pas (`max_num_batched_tokens`). Un prompt plus long que ce budget est traité sur plusieurs pas, entre lesquels les decodes en cours continuent d'avancer.

[^4]: Chiffre rapporté pour l'A10G sur AWS Builder Center, identique à la fiche NVIDIA de l'A10. L'A10G tire jusqu'à 300 W (nous avons mesuré 239 W) quand l'A10 est donnée pour 150 W : son plafond réel reste à vérifier par la mesure.

[^5]: Par token, le KV cache pèse $2 \text{ (K et V)} \times 28 \text{ couches} \times 2 \text{ têtes KV} \times 128 \text{ dimensions} \times 2 \text{ octets} \approx 28 \text{ Ko}$. Sur le payload decode (200 tokens en entrée, 1 000 en sortie), le contexte moyen est d'environ 700 tokens, d'où $M_{kv} \approx 20 \text{ Mo}$.

[^6]: À 131 ms, ce prefill tourne à environ 47 TFLOPS, soit 38 % de la puissance de crête. Le TTFT inclut aussi la tokenization et l'attente en file, négligeables à une requête.

[^7]: Samuel Williams, Andrew Waterman et David Patterson, « Roofline: An Insightful Visual Performance Model for Multicore Architectures », Communications of the ACM, 2009.

[^8]: Sous licence MIT.

[^9]: À chaque palier, le bench envoie dix fois plus de requêtes que la concurrence visée (de 10 à 5 120 requêtes), avec une graine fixe.

[^10]: `allenai/WildChat-1M`, figé à une révision précise : les 1 000 premières questions d'un échantillon mélangé avec une graine fixe, conversations masquées exclues.
