---
title: "vLLM : scheduling, batching et optimisation du prefill"
description: "Pourquoi un long prompt fige les réponses en cours : continuous
  batching, chunked prefill et budget de tokens du scheduler de vLLM, mesurés
  avec Qwen3-8B sur A10G."
date: 2027-01-02
tags: [vllm, inference, optimisation-inference, llm, gpu]
dossier: vllm-optimisation-production
episode: 4
draft: true
---

Dans [l'article précédent](/labs/vllm-gestion-memoire-kv-cache/), la mémoire fixait le nombre de requêtes servies ensemble. Nous passons ici au scheduler, qui choisit à chaque forward pass les requêtes qui avancent et leur nombre de tokens. Son réglage principal est un budget de tokens, `max_num_batched_tokens`. Il arbitre entre deux attentes : celle du premier token et celle des suivants.

Nous retirons aussi `--enforce-eager`, présent dans nos réglages depuis l'article 2, pour chercher l'origine des millisecondes de trop dans le decode.

Deux résultats du lab aident à régler un serveur vLLM en production :

- Un prompt de 2 000 tokens retarde d'environ 460 ms chaque réponse de Qwen3-8B déjà en cours. De 512 à 4 096 tokens le budget change surtout la forme de ce retard : quatre pauses de 150 ms ou une seule de 500 ms.
- Sans `--enforce-eager` Qwen2.5-1.5B produit ses tokens trois fois plus vite. Qwen3-8B gagne moins de 2 %.

## Quand le prefill ralentit le decode

Reprenons une mesure de l'article 3. La charge `prefill` envoie à Qwen3-8B des prompts de 2k tokens et demande 100 tokens de réponse. L'ITL (Inter-Token Latency) est l'intervalle entre deux tokens d'une même réponse :

| Requêtes simultanées | ITL médian | ITL p95 | ITL p99 |
| -------------------- | ---------- | ------- | ------- |
| 1                    | 36 ms      | 36 ms   | 36 ms   |
| 4                    | 39 ms      | 40 ms   | 500 ms  |
| 16                   | 48 ms      | 518 ms  | 519 ms  |

Avec une seule requête, les tokens arrivent régulièrement. À 16 requêtes, l'ITL médian reste proche de 50 ms, mais au moins un token sur vingt met plus d'une demi-seconde à venir. C'est à peu près la durée d'un prefill : un prompt de 2 000 tokens seul sur le GPU demande 512 ms de prefill.

Dans le lab de cet article, un prompt de 2k tokens arrive pendant que huit réponses sont en cours. Voici les tokens reçus par l'une d'elles autour de cette arrivée, prise comme instant zéro :

| Instant du token | Attente depuis le précédent |
| ---------------- | --------------------------- |
| −15 ms           | 37 ms                       |
| 23 ms            | 38 ms                       |
| 59 ms            | 37 ms                       |
| **558 ms**       | **499 ms**                  |
| 595 ms           | 37 ms                       |

Les sept autres réponses s'arrêtent au même moment et repartent ensemble.

Toutes les requêtes du batch partagent la même forward pass. Elle rend ses résultats en une fois, quand son dernier calcul est terminé. Une passe qui traite 2 000 tokens de prompt à côté de huit tokens de decode livre ces huit tokens à la fin du prefill.

> [!tip] Pour un dev
> C'est une tâche longue dans l'event loop de Node.js. Toutes les connexions ouvertes attendent qu'elle rende la main, même celles qui avaient une milliseconde de travail à faire.

Dans les articles précédents nous avons vu les limites physiques de l'inférence, puis celles de la mémoire. Ici nous regardons le partage du temps de calcul : pourquoi une nouvelle requête peut-elle ralentir toutes celles auxquelles vLLM est déjà en train de répondre ?

## Du static batching au continuous batching

Dans l'article 2 nous avons montré l'intérêt de grouper les requêtes : les poids sont lus une fois par forward pass, quel que soit le nombre de requêtes servies. Reste à décider quand une requête entre dans le batch et quand elle en sort.

Le static batching forme un groupe et le garde jusqu'à la fin de la réponse la plus longue. Prenons quatre places et des requêtes A à I, de longueurs différentes. Chaque colonne est une forward pass, chaque lettre un token produit. Le prefill est laissé de côté pour l'instant.

| Static batching | 1   | 2   | 3   | 4   | 5   | 6   | 7   | 8   |
| --------------- | --- | --- | --- | --- | --- | --- | --- | --- |
| Place 1         | A   | A   | ·   | ·   | ·   | ·   | ·   | ·   |
| Place 2         | B   | B   | B   | B   | B   | B   | B   | B   |
| Place 3         | C   | C   | C   | ·   | ·   | ·   | ·   | ·   |
| Place 4         | D   | D   | D   | D   | D   | ·   | ·   | ·   |

Après deux passes, A est terminée et sa place reste vide jusqu'à la fin de B. Sur 32 places disponibles, 18 produisent un token, soit 56 %. La requête suivante (E, absente de ce tableau) devrait attendre la fin de ces huit passes pour commencer.

Le continuous batching décide à chaque passe. L'idée vient d'[Orca](https://www.usenix.org/conference/osdi22/presentation/yu), un moteur d'inférence issu de la recherche sud-coréenne, présenté à la conférence OSDI en 2022. Ses auteurs parlent d'**iteration-level scheduling**. Une requête terminée libère sa place. La prochaine requête en attente dans la queue la prend dès la passe suivante, sans attendre la fin du batch. Les lettres en gras marquent l'arrivée d'une nouvelle requête :

| Continuous batching | 1   | 2   | 3     | 4     | 5   | 6     | 7     | 8   |
| ------------------- | --- | --- | ----- | ----- | --- | ----- | ----- | --- |
| Place 1             | A   | A   | **E** | E     | E   | E     | **H** | H   |
| Place 2             | B   | B   | B     | B     | B   | B     | B     | B   |
| Place 3             | C   | C   | C     | **F** | F   | F     | **I** | I   |
| Place 4             | D   | D   | D     | D     | D   | **G** | G     | G   |

Les 32 places servent et E commence à la troisième passe, sur le même GPU et avec le même modèle.

> [!tip] Pour un dev
> Le static batching est un `Promise.all` sur un lot de tâches, le lot suivant part quand la plus lente est terminée. Le continuous batching est un pool de workers : chacun prend la tâche suivante dans la queue dès qu'il a fini.

Dans nos mesures précédentes, avec 16 requêtes `decode` simultanées, une réponse de 1 000 tokens prend environ 42 s. En static batching, une requête arrivée juste après le départ du groupe attendrait ces 42 s avant son prefill. Avec le continuous batching de vLLM, le TTFT p95 mesuré à ce palier est de 0,8 s !

vLLM fonctionne ainsi par défaut et toutes nos mesures depuis l'article 2 en profitent déjà. Le budget, lui, limite le nombre de tokens traités dans une même passe, ce qui peut découper un long prompt.

## Anatomie d'une itération

Reprenons nos huit réponses en cours et le prompt de 2 000 tokens, cette fois avec un budget de 256 tokens. À chaque passe, une réponse en cours calcule un seul token, soit huit tokens pour les huit réponses. Le reste du budget va au prompt. Une ligne du tableau correspond à une passe, avec la durée relevée dans le log de vLLM :

| Passe           | Tokens des 8 réponses (1 chacune) | Tokens lus du prompt | Total de la passe | Durée de la passe |
| --------------- | --------------------------------- | -------------------- | ----------------- | ----------------- |
| avant l'arrivée | 8                                 | 0                    | 8                 | 37 ms             |
| 1               | 8                                 | 248                  | 256               | 79 ms             |
| 2               | 8                                 | 248                  | 256               | 80 ms             |
| …               | 8                                 | 248                  | 256               | …                 |
| 8               | 8                                 | 248                  | 256               | 85 ms             |
| 9               | 8                                 | 16                   | 24                | 44 ms             |
| après           | 8                                 | 0                    | 8                 | 37 ms             |

Le prompt est lu en neuf passes : huit morceaux de 248 tokens, puis les 16 derniers. Les huit réponses continuent d'avancer d'un token à chaque fois. Pendant la lecture des gros morceaux, elles l'attendent environ 80 ms au lieu de 37.

Le [code du scheduler](https://github.com/vllm-project/vllm/blob/v0.35.0/vllm/v1/core/sched/scheduler.py) n'a ni phase de prefill ni phase de decode. Il compare, pour chaque requête, les tokens déjà calculés à ceux qu'elle contient, puis il comble l'écart. Une réponse en cours a un token de retard. Notre prompt en a 2 000 à son arrivée.

À chaque itération, vLLM enchaîne quatre étapes :

1. Le scheduler repart du budget complet, ici 256 tokens.
2. Il parcourt `RUNNING`, la liste des requêtes déjà admises. Chacune reçoit les tokens qui lui manquent, dans la limite du budget restant.
3. S'il reste du budget, il admet des requêtes de la queue `WAITING`. Il leur faut aussi assez de blocs libres dans le KV cache et une place parmi les `max_num_seqs`. Une préemption pendant l'étape 2 suspend les admissions jusqu'à la passe suivante.
4. Le model runner exécute le batch sur le GPU en une forward pass. Chaque réponse en cours y gagne un token.

Une nouvelle requête se place à la fin de `RUNNING`. Nos huit réponses sont servies avant elle et aucune ne saute de passe. Leur token arrive quand même plus tard, puisque toutes les requêtes du batch attendent la fin de la même passe.

Dans ce tableau, le continuous batching fait entrer le prompt dans un batch déjà en route. Le chunked prefill le répartit sur neuf passes.

> [!tip] Pour un ops
> Le budget joue le rôle du quantum dans le scheduler d'un OS, c.-à-d. le temps de CPU accordé à un processus avant de passer au suivant. Un processus long est découpé en tranches pour laisser avancer les autres. Ici, la tranche se compte en tokens et toutes les requêtes du batch avancent pendant la même tranche.

## Le chunked prefill : choisir la taille des morceaux

Le chunked prefill découpe un long prompt en morceaux, calculés dans les mêmes passes que les réponses en cours. [Sarathi-Serve](https://www.usenix.org/conference/osdi24/presentation/agrawal), présenté à OSDI en 2024, s'en sert pour ajouter des requêtes au batch sans suspendre le decode. vLLM V1 [l'active par défaut](https://docs.vllm.ai/en/stable/configuration/optimization/) dès que c'est possible.

Le budget fixe la taille des morceaux. Avant de lancer le lab, nous pouvons estimer son effet avec deux mesures de l'article 3. Lire 2 000 tokens de prompt prend 512 ms, soit 0,256 ms par token. Une passe de decode dure environ 40 ms. Dans une passe qui fait les deux, il y a deux cas extrêmes :

- Les deux travaux se recouvrent et la passe dure autant que le plus long des deux.
- Ils s'additionnent et la passe dure la somme des deux.

Chaque estimation ci-dessous va du premier cas au second, toujours pour un prompt de 2 000 tokens qui arrive pendant huit réponses :

| Budget | Passes | Durée d'une passe | TTFT du prompt | Retard de chaque réponse |
| ------ | ------ | ----------------- | -------------- | ------------------------ |
| 256    | 9      | 63 à 103 ms       | 548 à 872 ms   | 188 à 512 ms             |
| 512    | 4      | 129 à 169 ms      | 512 à 672 ms   | 352 à 512 ms             |
| 1 024  | 2      | 260 à 300 ms      | 512 à 592 ms   | 432 à 512 ms             |
| 2 048  | 1      | 512 à 552 ms      | 512 à 552 ms   | 472 à 512 ms             |
| 4 096  | 1      | 512 à 552 ms      | 512 à 552 ms   | 472 à 512 ms             |

Un petit budget raccourcit chaque pause, mais le nouveau prompt attend plus longtemps son premier token. À partir de 2 048, notre prompt tient déjà dans une seule passe et le budget ne change plus rien pour lui.

La dernière colonne départage les deux cas. Si les travaux s'additionnent, chaque réponse perd 512 ms quel que soit le budget, en une ou plusieurs fois. S'ils se recouvrent, un budget de 256 ramène cette perte à 188 ms.

En cas de recouvrement, un petit morceau serait même gratuit, jusqu'à environ 156 tokens (40 ms de decode ÷ 0,256 ms par token). On vérifiera les deux idées dans le lab, avec des prompts de 32 à 2k tokens.

Un gros budget favorise le débit. Chaque passe relit tous les poids du modèle et un gros morceau répartit cette lecture sur plus de tokens. La [documentation de vLLM](https://docs.vllm.ai/en/stable/configuration/optimization/) conseille de dépasser 8 192 pour le débit, surtout avec un petit modèle sur un gros GPU. Elle cite 2 048 comme exemple de petite valeur, favorable à l'ITL. Sur notre A10G, cette « petite » valeur autorise déjà des pauses d'une demi-seconde : un même budget donne des durées différentes selon le GPU et le modèle.

> [!tip] Pour un dev
> C'est un long calcul que l'on découpe avec `setImmediate` pour rendre la main à l'event loop entre deux morceaux. Plus ils sont petits, plus le serveur reste réactif et plus le calcul met de temps à finir.

## Les réglages du scheduler

Quatre paramètres agissent sur le partage d'une passe. Voici [leurs valeurs par défaut](https://github.com/vllm-project/vllm/blob/v0.35.0/vllm/config/scheduler.py) avec vLLM v0.35.0, pour un serveur sur notre A10G :

| Paramètre                      | Défaut        | Ce qu'il règle                                   |
| ------------------------------ | ------------- | ------------------------------------------------ |
| `max_num_batched_tokens`       | 2 048         | le budget de tokens d'une passe                  |
| `max_num_seqs`                 | 256           | le nombre de requêtes dans `RUNNING`             |
| `long_prefill_token_threshold` | 0 (désactivé) | la part du budget qu'un seul prompt peut prendre |
| `prefill_schedule_interval`    | 1             | la fréquence des passes qui acceptent du prefill |

vLLM impose un budget au moins égal à `max_num_seqs`. Même avec une liste `RUNNING` pleine, chaque réponse en cours garde ainsi son token à chaque passe. Avec Qwen3-8B, nous sommes loin de cette limite : dans l'article 3 nous avons calculé que 16 à 28 requêtes, selon la charge, remplissent le KV cache.

Les deux derniers paramètres changent la répartition du prefill. Quand deux longs prompts arrivent ensemble, le premier prend tout le budget et le second attend. Un seuil dans `long_prefill_token_threshold` leur permet d'avancer dans la même passe. Avec `prefill_schedule_interval` à 2, une passe sur deux est réservée au decode et le TTFT des prompts s'allonge.

Dans le lab, on ne fera varier que le budget.

### `fcfs` ou `priority`

La politique de scheduling choisit la prochaine requête à admettre. Par défaut, c'est `fcfs` (first come, first served : premier arrivé, premier servi). Elle désigne aussi la « victime » d'une préemption, quand le KV cache est plein :

|                          | `fcfs` (par défaut)          | `priority`                                                   |
| ------------------------ | ---------------------------- | ------------------------------------------------------------ |
| Prochaine admise         | la plus ancienne de la queue | la valeur de `priority` la plus basse, puis la plus ancienne |
| Victime d'une préemption | la dernière admise           | la valeur de `priority` la plus haute, puis la plus récente  |

Prenons un serveur partagé entre un chat et des résumés de documents lancés en tâche de fond. Il démarre avec `--scheduling-policy priority` et les résumés arrivent avec une valeur plus haute que le chat, qui garde 0 par défaut :

```json
{
  "model": "Qwen/Qwen3-8B",
  "priority": 10,
  "messages": [{ "role": "user", "content": "Résume ce document : …" }]
}
```

Un message de chat passe devant tous les résumés en attente. Les résumés déjà dans `RUNNING` continuent : si le serveur est plein, le message attend qu'une place ou des blocs se libèrent. Une fois admis, il partage le budget comme les autres et un long résumé peut toujours figer sa réponse.

La valeur de `priority` vient du client. Sur un serveur partagé, c'est à la gateway de la fixer, sinon chacun peut se déclarer prioritaire.

> [!tip] Pour un ops
> C'est une `PriorityClass` Kubernetes avec `preemptionPolicy: Never`. Le pod passe devant les autres dans la queue du scheduler, sans expulser ceux qui tournent déjà.

Nous ne mesurons pas `priority` dans cet article. Elle change l'ordre d'entrée et laisse intacte la durée des pauses alors que c'est justement notre sujet.

## Les CUDA graphs et l'énigme du decode

Dans l'article 2 j'ai volontairement laissé une énigme ouverte : avec Qwen2.5-1.5B, le decode prenait 26 ms par token contre 5 ms en théorie. Je soupçonnais le mode `--enforce-eager`, gardé aussi dans l'article 3.

Une passe de decode est une longue suite de kernels. Un kernel est ici un petit programme exécuté par le GPU, pour une multiplication de matrices par exemple. En mode `eager` (exécution immédiate), le CPU les lance un par un en séquence. Quand chaque kernel est très court le GPU [finit avant que le CPU ait préparé le suivant](https://pytorch.org/blog/accelerating-pytorch-with-cuda-graphs/) et il attend.

`--enforce-eager` désactive deux optimisations :

- `torch.compile` réécrit le calcul du modèle au démarrage, pour exécuter moins d'opérations et en lancer moins.
- Les CUDA graphs enregistrent la suite de kernels une fois, puis la rejouent avec un seul appel du CPU.

Un graph ne rejoue que les tailles de batch enregistrées au démarrage. Par défaut, [vLLM en prépare](https://github.com/vllm-project/vllm/blob/v0.35.0/docs/design/cuda_graphs.md) pour le decode pur et pour les passes mixtes, jusqu'à 512 tokens sur notre A10G.

Nous les avons réactivées l'une après l'autre, avec une seule requête à la fois. Le TPOT (Time Per Output Token) est le temps moyen entre deux tokens d'une réponse, une fois le premier affiché. « GPU actif » est la part du temps où au moins un kernel tourne. Les blocs sont ceux que vLLM peut allouer au KV cache :

| Modèle       | Configuration        | TPOT        | GPU actif | Blocs du KV cache |
| ------------ | -------------------- | ----------- | --------- | ----------------- |
| Qwen2.5-1.5B | eager                | 26,3 ms     | 35 %      | 10 048            |
| Qwen2.5-1.5B | avec `torch.compile` | 14,5 ms     | 56 %      | 10 048            |
| Qwen2.5-1.5B | standard (les deux)  | **8,1 ms**  | 100 %     | 9 792             |
| Qwen3-8B     | eager                | 35,0 ms     | 100 %     | 552               |
| Qwen3-8B     | avec `torch.compile` | 34,8 ms     | 100 %     | 480               |
| Qwen3-8B     | standard (les deux)  | **34,4 ms** | 100 %     | 423               |

Avec le petit modèle, le decode passe de 26 à 8 ms par token. Le GPU attendait les deux tiers du temps en mode eager et il n'attend plus du tout en mode standard. Les millisecondes de trop venaient surtout de cette attente.

Avant le lab, je pensais que les CUDA graphs apporteraient plus de la moitié du gain. Notre mesure nous dit l'inverse : `torch.compile` retire 11,8 ms par token (de 26,3 à 14,5), soit 65 % du gain. Les CUDA graphs, ajoutés ensuite, retirent les 6,4 ms restantes (de 14,5 à 8,1). Je me suis donc trompé...

Le gros modèle ne gagne presque rien. Ses kernels sont plus longs, le CPU a le temps de préparer la suite et le GPU était déjà actif à 100 %. La lecture des poids reste sa vraie limite.

Ces optimisations lui coûtent surtout de la mémoire. Le KV cache perd 129 blocs sur 552, soit 23 % de sa capacité pour 2 % de vitesse. Sur un GPU où la mémoire manque, `--enforce-eager` mérite un test.

Nous avons mesuré l'attente du GPU, pas le coût de lancement de chaque kernel : je pense que ce coût est l'explication la plus cohérente avec nos chiffres. Il reste aussi 3 ms entre la mesure et le plancher théorique, qui suppose une bande passante utilisée à 100 %.

> [!tip] Pour un dev
> C'est le problème N+1 avec une base de données. Chaque requête SQL est rapide, mais les allers-retours prennent plus de temps que le travail. Un CUDA graph ressemble à une procédure stockée : la suite de requêtes est enregistrée dans la base et un seul appel la lance en entier.

## Le lab : prédictions et protocole

Le dossier `04-scheduling` de [notre repo](https://github.com/scombat/vllm-lab) sert Qwen3-8B sur la même A10G, sans `--enforce-eager` cette fois. Nous relançons le serveur avec cinq budgets : 256, 512, 1 024, 2 048 et 4 096 tokens.

À chaque budget, nous jouons deux expériences :

- **L'expérience isolée.** Huit réponses de 1k tokens sont en cours. Toutes les 5 s, un prompt de 2k tokens arrive et demande un seul token. Nous répétons cette arrivée 30 fois.
- **La charge réaliste.** Huit conversations de `wildchat` tournent en continu, soit 64 requêtes. En parallèle, 90 prompts de 2 000 tokens arrivent au hasard, 0,3 par seconde en moyenne.

La première mesure la pause causée par un seul prompt. La seconde vérifie ce que les utilisateurs ressentent.

Les prompts sont les mêmes à chaque budget et ils sont tous différents entre eux : le prefix caching ne devrait pas pouvoir fausser la comparaison. Nous rejetons tout run qui contient une préemption pour que nous puissions mesurer le scheduler et non la mémoire cette fois.

Le SLO ne change pas : un TTFT p95 sous 1 s et un TPOT p95 sous 50 ms.

Voici mes prédictions :

| Question                                                                            | Expérience | Prédiction                               |
| ----------------------------------------------------------------------------------- | ---------- | ---------------------------------------- |
| Combien de passes faut-il pour lire le prompt, du plus petit budget au plus grand ? | Isolée     | 9, 4, 2, 1 et 1                          |
| Combien de temps dure une passe mixte à 2 048 ?                                     | Isolée     | De 512 à 552 ms                          |
| Un budget de 256 réduit-il le retard de chaque réponse ?                            | Isolée     | Oui, d'au moins 40 % par rapport à 2 048 |
| Un budget de 256 allonge-t-il le TTFT du long prompt ?                              | Isolée     | Oui, d'au moins 5 %                      |
| Jusqu'à quelle taille un morceau de prefill est-il gratuit ?                        | Isolée     | Environ 156 tokens                       |
| Quelle part des ITL dépasse 250 ms ?                                                | Réaliste   | 1,3 % à 2 048, presque aucun à 512       |
| Quel est le TPOT moyen des conversations ?                                          | Réaliste   | 42,4 ms à 256, 46,6 ms à 2 048           |

## Les résultats

Tous les runs sont allés au bout sans une seule préemption. Avec les mesures sur les CUDA graphs nous avons dépensé environ 2,40 $ de GPU. Vérifions avec les mesures des tests (🟢 juste, 🟡 pas très loin, 🔴 raté) :

| Question                                          | Prédiction                         | Mesure                                          |
| ------------------------------------------------- | ---------------------------------- | ----------------------------------------------- |
| Combien de passes pour lire le prompt ?           | 9, 4, 2, 1 et 1                    | 🟢 9, 4, 2, 1 et 1                              |
| Combien de temps dure une passe mixte à 2 048 ?   | De 512 à 552 ms                    | 🟡 499 ms                                       |
| De combien un budget de 256 réduit-il le retard ? | Au moins 40 %                      | 🔴 18 %                                         |
| De combien allonge-t-il le TTFT du long prompt ?  | Au moins 5 %                       | 🟢 39 %                                         |
| Jusqu'à quelle taille un morceau est-il gratuit ? | Environ 156 tokens                 | 🔴 Aucun ne l'est : 32 tokens coûtent déjà 7 ms |
| Quelle part des ITL dépasse 250 ms ?              | 1,3 % à 2 048, presque aucun à 512 | 🟢 1,4 % à 2 048, aucun à 512                   |
| Quel est le TPOT moyen des conversations ?        | 42,4 ms à 256, 46,6 ms à 2 048     | 🟡 46,1 ms à 256, 47,6 ms à 2 048               |

Nous avons bien prédit le découpage et la fréquence des pauses. Nous avons surestimé les gains du petit budget.

Les tableaux complets sont dans [le repo](https://github.com/scombat/vllm-lab/blob/main/results/04-scheduling/summary.md).

### Un long prompt au milieu de huit réponses

Chaque ligne donne la valeur médiane des 30 arrivées. La pause est la durée d'une passe mixte, pendant laquelle aucune réponse n'avance. Le retard est le temps total perdu par chaque réponse une fois le prompt lu :

| Budget | Passes mixtes | Durée d'une pause | Retard par réponse | TTFT du long prompt |
| ------ | ------------- | ----------------- | ------------------ | ------------------- |
| 256    | 9             | 83 ms             | 383 ms             | 774 ms              |
| 512    | 4             | 150 ms            | 455 ms             | 672 ms              |
| 1 024  | 2             | 272 ms            | 474 ms             | 603 ms              |
| 2 048  | 1             | 499 ms            | 468 ms             | 557 ms              |
| 4 096  | 1             | 499 ms            | 467 ms             | 561 ms              |

De 512 à 4 096, chaque réponse perd à peu près le même temps, entre 455 et 474 ms. Le budget change surtout la répartition de ce temps : un long silence ou plusieurs petits. Seul le budget de 256 en fait disparaître une partie.

Le graphique suit les huit réponses pendant une série de six arrivées. Chaque point est le temps entre deux tokens et chaque ligne pointillée marque l'arrivée d'un long prompt :

![ITL des huit réponses au fil du temps, un cadre par budget : à chaque arrivée d'un long prompt, neuf pauses d'environ 83 ms à 256, une seule de 499 ms à 2 048 et 4 096.](./vllm-scheduling-batching-prefill/interference.svg "Les huit réponses pendant six arrivées d'un long prompt, par budget")

Le long prompt paie la différence. À 256, il attend son premier token 217 ms de plus qu'à 2 048.

Le budget de 4 096 se comporte comme celui de 2 048 tant que les prompts arrivent un par un. Quand deux arrivent ensemble, ils entrent dans la même passe et les huit réponses se figent pendant 976 ms.

### Aucun chunk n'est gratuit

Nous avions imaginé qu'un petit morceau de prefill se glisserait dans une passe sans la rallonger. Au budget 2 048, nous avons injecté des prompts de plus en plus longs pour trouver la limite. Une passe de decode seule y dure 37,5 ms :

| Tokens de prompt        | 32    | 64    | 128   | 256    | 512    | 1 024  |
| ----------------------- | ----- | ----- | ----- | ------ | ------ | ------ |
| Durée de la passe mixte | 43 ms | 49 ms | 65 ms | 121 ms | 153 ms | 278 ms |

La passe s'allonge dès 32 tokens. Le prefill et le decode se recouvrent un peu mais toujours beaucoup moins que dans notre scénario le plus optimiste.

Une passe dure 83 ms avec 248 tokens de prompt au budget 256, mais 121 ms avec 256 tokens au budget 2 048. J'ai soupçonné les CUDA graphs et nous avons rejoué le budget 512 sans graph pour les passes mixtes : leur durée n'a pas bougé. Je n'ai pas d'explication à ce stade.

### La charge réaliste

Les colonnes sur l'ITL portent sur les conversations, tant que les huit tournent ensemble. Une conversation respecte le SLO si son TTFT et son TPOT passent tous les deux. La première ligne sert de référence, sans long prompt :

| Budget                      | ITL p99 | ITL > 100 ms | ITL > 250 ms | TPOT p95 | Conversations dans le SLO | TTFT p95 des longs prompts |
| --------------------------- | ------- | ------------ | ------------ | -------- | ------------------------- | -------------------------- |
| 2 048, conversations seules | 40 ms   | 0,01 %       | 0,01 %       | 37,8 ms  | 100 %                     | sans objet                 |
| 256                         | 91 ms   | 0 %          | 0 %          | 50,6 ms  | 88 %                      | 1 446 ms                   |
| 512                         | 157 ms  | 5,8 %        | 0 %          | 52,2 ms  | 78 %                      | 1 185 ms                   |
| 1 024                       | 278 ms  | 2,9 %        | 2,9 %        | 52,5 ms  | 80 %                      | 1 007 ms                   |
| 2 048                       | 501 ms  | 1,4 %        | 1,4 %        | 52,7 ms  | 80 %                      | 951 ms                     |
| 4 096                       | 501 ms  | 1,4 %        | 1,4 %        | 52,5 ms  | 77 %                      | 960 ms                     |

Un petit budget crée des pauses plus courtes, mais plus nombreuses. Passer de 2 048 à 1 024 double la part des ITL au-dessus de 250 ms : le prompt est coupé en deux et chaque moitié dépasse encore le seuil. Il faut descendre à 512 pour les faire disparaître.

La courbe donne la part des ITL qui durent au moins le temps lu en abscisse, pour les conversations. Elle couvre le run entier, y compris sa fin plus calme : ses parts sont un peu plus basses que celles du tableau. Les budgets de 2 048 et 4 096 se superposent :

![Part des ITL au moins aussi longs qu'une durée donnée, une courbe par budget : environ 10 % des ITL font des pauses de 80 à 100 ms à 256, 1,3 % des pauses de 500 ms à 2 048 et 4 096.](./vllm-scheduling-batching-prefill/itl.svg "Part des ITL au moins aussi longs qu'une durée donnée, par budget")

Le TPOT ne montre presque pas ces pauses. Son p95 varie de 2 ms entre les budgets, alors que l'ITL p99 passe de 91 à 501 ms. Un tableau de bord qui suit seulement le TPOT manque les pauses que l'utilisateur voit à l'écran.

Aucun budget ne tient notre SLO quel que soit le cas. Le TTFT p95 des longs prompts passe bien sous la seconde à partir de 2 048. Mais le TPOT p95 dépasse 50 ms à tous les budgets, pour les conversations comme pour les longs prompts.

Les pauses n'expliquent qu'une partie de ce dépassement. À 2 048, une passe dure en moyenne 10,5 ms de plus que sans les longs prompts. Les passes mixtes en ajoutent 6,5. Les 4 autres viennent du batch, qui grossit : une fois leur prompt lu, les nouvelles requêtes génèrent aussi leur réponse à côté des conversations.

Ces résultats valent pour un GPU, un modèle et une seule séquence d'arrivées. Un écart de quelques points entre deux budgets, comme 77 et 80 %, représente deux conversations sur 64 : aucun besoin de l'interpréter.

## Ce que l'on en retient pour la production

**Il faut choisir le budget de tokens (`max_num_batched_tokens`) en fonction du temps d'attente entre deux tokens (ITL) acceptable pour les utilisateurs finaux.** Plus ce budget est grand, plus leurs réponses se figent longtemps quand un long prompt arrive. Pour trouver un point de départ, on divise l'ITL maximal accepté par le temps que met le GPU à lire un token de prompt. Il reste ensuite à vérifier cette valeur avec son modèle sur son GPU :

$$
\text{budget de tokens} \approx \frac{\text{ITL maximal accepté}}{\text{temps de lecture d'un token de prompt}}
$$

**Le bon budget dépend aussi de l'usage.** Dans un chat affiché en streaming, l'utilisateur voit chaque pause : un budget de 512 lui évite les silences de plus de 250 ms. Pour des résumés lancés en tâche de fond, personne ne regarde les tokens arriver : un budget plus grand convient.

**La longueur des plus longs prompts fixe le budget maximal utile. On peut choisir moins, mais on ne gagne rien à choisir plus.** Avec un budget de 2 048, un prompt de 2 000 tokens est déjà lu en une seule passe : à 4 096, il n'est pas lu plus vite. La place en plus laisse par contre entrer un deuxième prompt dans la même passe. Quand deux prompts sont arrivés ensemble, la pause a doublé.

**Il faut surveiller le p99 de l'ITL en plus du TPOT**, car le TPOT est une moyenne qui nous cache les pauses que les utilisateurs ressentent. vLLM [expose les deux](https://github.com/vllm-project/vllm/blob/v0.35.0/vllm/v1/metrics/loggers.py) : `vllm:inter_token_latency_seconds` pour l'ITL et `vllm:request_time_per_output_token_seconds` pour le TPOT.

**Avec un petit modèle, mieux vaut garder `torch.compile` et les CUDA graphs** : ils ont divisé par trois le temps par token de Qwen2.5-1.5B. Avec un modèle qui occupe déjà tout le GPU, le gain est bien plus faible, environ 2 % pour Qwen3-8B. On peut alors les désactiver avec `--enforce-eager` pour rendre de la mémoire au KV cache.

Pour situer son modèle, on estime d'abord le temps que met le GPU à lire tous les poids, ce qu'il doit faire à chaque token :

$$
\text{temps GPU par token} \approx \frac{\text{poids du modèle}}{\text{bande passante mémoire du GPU}}
$$

Plus ce temps est court, plus le GPU risque d'attendre le CPU. On le vérifie en mode eager, en regardant la part du temps où le GPU est actif. À 100 %, il n'attend pas et le gain sera faible. En dessous, on peut estimer le TPOT que l'on obtiendrait sans attente :

$$
\text{TPOT sans attente} \approx \text{TPOT en mode eager} \times \text{part de GPU actif}
$$

Pour Qwen2.5-1.5B, cette estimation donne 9 ms et nous avons mesuré 8,1 ms. Ces formules donnent un ordre de grandeur : nous les avons comparées à deux modèles sur un seul GPU.

**Quand aucun budget ne tient le SLO, comme dans notre lab, il faut séparer les charges.** Avec un serveur pour le chat et un autre pour le traitement de documents en tâche de fond, les longs prompts ne figent plus les conversations. vLLM sait aussi placer le prefill et le decode sur des instances différentes. [Sa documentation](https://github.com/vllm-project/vllm/blob/v0.35.0/docs/features/disagg_prefill.md) y voit un moyen bien plus fiable de contrôler les pauses, encore expérimental. Nous y reviendrons dans l'article sur le disaggregated serving.

## Conclusion

Une nouvelle requête ralentit toutes les autres parce qu'elles partagent la même passe. Tant que le GPU lit le prompt qui arrive, les réponses en cours attendent leur prochain token.

Le budget de tokens règle la durée de chaque pause. Sur notre A10G, il ne réduit presque pas le retard total. Un prompt de 2k tokens coûte environ 460 ms à chaque réponse, sauf au budget 256 où il en coûte 383. J'espérais mieux d'un petit budget et je me suis trompé.

L'énigme de l'article 2 est en grande partie résolue. Le GPU attendait le CPU entre deux kernels. Sans cette attente, le decode du petit modèle passe de 26 à 8 ms par token.

Qwen3-8B reste à 34 ms, car chaque token l'oblige à relire 16 Go de poids. Le prochain article cherchera à les alléger, avec la quantification.
