---
title: "vLLM : la gestion de la mémoire"
description: "Combien de requêtes tiennent dans 24 Go de VRAM : KV cache,
  PagedAttention, préemption et prefix caching dans vLLM, calculés puis mesurés
  avec Qwen3-8B sur A10G."
date: 2027-01-01
tags: [vllm, inference, optimisation-inference, llm, gpu]
dossier: vllm-optimisation-production
episode: 3
draft: true
---

Dans [l'article précédent](/labs/vllm-inference-contraintes-materielles/), le KV cache n'a jamais dépassé 48 % d'occupation. Nous passons ici à Qwen3-8B, un modèle qui remplit la mémoire de notre A10G, pour voir comment vLLM la gère. D'après nos calculs, il restait encore de la place pour environ 35 000 tokens de KV cache, contre 643 000 avec le modèle précédent.

Derrière cet article nous allons tester deux idées :

- Le nombre de requêtes qu'un GPU peut servir en même temps se calcule avant même de lancer le serveur.
- Le partage des préfixes communs peut ensuite multiplier ce nombre par presque quatre sur notre charge de test.

Nous suivons la mémoire dans l'ordre où vLLM la distribue : les postes qui occupent la VRAM, le coût d'un token en cache, le découpage en blocs, puis la réaction du scheduler quand le KV cache n'a plus de bloc libre. Le prefix caching vient ensuite, comme première optimisation de notre série. Chacune de nos prédictions sera confrontée à une mesure. (J'espère, cette fois, ne pas me tromper !)

## Où passent les 24 Go

Au démarrage, vLLM répartit la VRAM entre quatre postes :

- les poids du modèle, chargés une fois et de taille fixe ;
- les activations, c.-à-d. les résultats intermédiaires d'une forward pass, libérés à la fin de celle-ci ;
- le contexte CUDA et une petite marge de sécurité ;
- le KV cache, qui reçoit tout le reste.

Le dernier poste est une variable d'ajustement. vLLM charge les poids et exécute une passe à blanc. Il mesure ensuite la mémoire encore libre pour l'attribuer au KV cache[^1]. Avec Qwen2.5-1.5B, le log de l'épisode 2 de notre lab' donne la répartition exacte. Pour Qwen3-8B, nous reprenons les mêmes chiffres en changeant seulement les poids[^2].

| Poste                             | Qwen2.5-1.5B (mesuré) | Qwen3-8B (estimation) |
| --------------------------------- | --------------------- | --------------------- |
| Poids chargés                     | 3,2 Go                | 16,5 Go               |
| Activations, contexte CUDA, marge | 2,3 Go                | 2,3 Go                |
| KV cache                          | 18,4 Go               | 5,1 Go                |
| KV cache, en tokens               | 643 072               | ≈ 35k                 |

> [!tip] Pour un dev
> Les poids jouent le rôle du binaire chargé en mémoire : leur taille est connue et ne bouge plus. Le KV cache est la heap : il grandit avec le nombre et la longueur des requêtes.

La place en octets est divisée par 3,6 et la capacité en tokens par 18. L'écart entre les deux vient du prix d'un token, plus élevé avec le gros modèle.

## Le prix d'un token en cache

Le KV cache garde deux vecteurs par token et par couche : la clé (K) et la valeur (V). À chaque nouveau token, le modèle calcule une query (Q) qu'il compare aux clés de tous les tokens précédents. Il lit ensuite leurs valeurs en proportion de la ressemblance.

Imaginons une boîte par token. La clé est l'étiquette collée dessus, la valeur est son contenu. La query est la question que pose un token pour savoir quelles boîtes ouvrir. Prenons la phrase « Le chat mange la souris », lue de gauche à droite :

| Token  | Key : son étiquette  | Value : ce qu'il transmet               | Query : ce qu'il cherche              | Relation trouvée          |
| ------ | -------------------- | --------------------------------------- | ------------------------------------- | ------------------------- |
| Le     | déterminant masculin | un nom masculin qui suit le déterminant | « Qu'y a-t-il avant moi ? »           | aucune, il est le premier |
| chat   | nom d'animal         | `animal` `félin` `domestique`           | « Quel déterminant m'accompagne ? »   | chat → Le                 |
| mange  | verbe d'action       | `action` `se nourrir` `présent`         | « Qui fait l'action ? »               | mange → chat              |
| la     | déterminant féminin  | un nom féminin qui suit le déterminant  | « Quel verbe attend un complément ? » | la → mange                |
| souris | nom d'animal         | `animal` `rongeur` `proie`              | « Quelle action me concerne ? »       | souris → mange            |

Suivons « mange ». Sa query demande qui fait l'action. L'étiquette de « chat » y répond le mieux, le contenu de sa boîte compte alors plus que celui de « Le ». Le modèle sait maintenant que c'est le chat qui mange.

Une fois « mange » traité, sa query ne sert plus. Sa clé et sa valeur seront relues par « la », par « souris » et par tous les tokens suivants. Ce sont ces deux-là que garde le KV cache, comme son nom l'indique.

Ces étiquettes sont une image. Dans le modèle, Q, K et V sont des vecteurs de nombres, calculés avec des poids appris à l'entraînement. Chaque tête d'attention apprend son propre type de relation, bien moins lisible que dans ce tableau. Un mot peut aussi être découpé en plusieurs tokens.

> [!tip] Pour un dev
> C'est une recherche par similarité dans une base vectorielle. La query est ce que l'on recherche. Chaque ligne de la base associe une key à une value. La key sert d'index et la value contient l'information à récupérer, comme `animal` et `félin` pour « chat ». La query est comparée à toutes les keys et chaque ligne reçoit un score de ressemblance.
>
> Une base vectorielle trierait ces scores pour renvoyer les meilleures lignes. L'attention les garde toutes et mélange leurs values, chacune dosée par son score : « mange » reçoit beaucoup de « chat » et un peu de « Le ». Le KV cache est cette table. Elle gagne une ligne à chaque nouveau token.

La taille de cette table se déduit du fichier `config.json` du modèle. Pour Qwen3-8B, avec 36 couches, 8 têtes d'attention KV et 128 dimensions par tête, en BF16[^3] :

$$
m_{\text{token}} = 2 \times 36 \times 8 \times 128 \times 2 \ \text{octets} = 147\,456 \ \text{octets} \approx 147 \ \text{Ko}
$$

Le premier 2 compte K et V, le dernier les octets d'un nombre en BF16. Le même calcul donnait 28,7 Ko pour Qwen2.5-1.5B, qui a moins de couches (28) et surtout moins de têtes d'attention KV (2). Le nombre de paramètres n'apparaît pas dans notre formule : deux modèles de même taille peuvent avoir un KV cache très différent[^4].

Une conversation de 4 000 tokens occupe ainsi 590 Mo sur Qwen3-8B. Avec 5,1 Go de KV cache, notre GPU peut garder environ huit conversations de cette taille en même temps (5,1 Go ÷ 590 Mo ≈ 8,6).

## La fragmentation du KV cache

La méthode la plus directe consiste à réserver un espace contigu par requête, à la longueur maximale autorisée. Le serveur ne sait pas à l'avance combien de tokens la réponse contiendra, il prévoit le pire cas.

Appliquons-la à Qwen3-8B, dont le contexte va jusqu'à 40 960 tokens :

$$
40\,960 \times 147\,456 \ \text{octets} \approx 6{,}0 \ \text{Go}
$$

Une seule requête demanderait plus que les 5,1 Go disponibles, même pour répondre « oui ». Une réponse de 1 000 tokens à un prompt de 200 utiliserait 3 % de sa réservation.

Le kernel d'un système d'exploitation et mes confrères et consœurs duoquadragintiens qui ont aussi fait le projet « KFS-3 » (Kernel From Scratch) connaissent très bien ce problème : le kernel doit partager la RAM entre tous les processus. S'il donnait à chacun un seul morceau contigu la RAM se remplirait vite de trous inutilisables. C'est la fragmentation et elle prend deux formes : interne et externe. La fragmentation interne est l'espace réservé qui reste vide à l'intérieur d'une allocation, comme notre « oui » dans sa réservation de 6 Go. La fragmentation externe est l'espace libre entre les allocations, trop morcelé pour en accueillir une nouvelle. L'article fondateur de vLLM les a mesurées sur les moteurs de l'époque : entre 20,4 % et 38,2 % seulement de la mémoire du KV cache contenait de vrais tokens[^5].

Le kernel a une solution éprouvée depuis des décennies : la mémoire paginée. Il découpe la RAM en pages de taille fixe (4 Ko le plus souvent sous Linux) et les distribue à la demande. Un processus croit disposer d'un espace continu alors que ses pages sont dispersées dans la RAM. Les créateurs de vLLM sont partis de cette idée pour gérer la VRAM (et c'est vraiment brillant !)

## PagedAttention : des pages pour le KV cache

PagedAttention applique la mémoire paginée du kernel au KV cache. vLLM découpe le KV cache en blocs de taille fixe, 64 tokens dans notre configuration[^6]. Une requête reçoit un bloc quand elle en a besoin, à n'importe quel endroit de la mémoire. Une table de correspondance garde l'ordre des blocs.

```mermaid
flowchart LR
  accTitle: La table de blocs relie les blocs logiques d'une requête aux blocs physiques du GPU
  subgraph R[Requête A, 150 tokens]
    A0[Bloc 0 : 64 tokens]
    A1[Bloc 1 : 64 tokens]
    A2[Bloc 2 : 22 tokens]
  end
  subgraph G[KV cache sur le GPU]
    P7[Bloc physique 7]
    P2[Bloc physique 2]
    P9[Bloc physique 9]:::key
    L[Blocs libres]
  end
  A0 --> P7
  A1 --> P2
  A2 --> P9
```

L'article initial de vLLM pose lui-même l'analogie : les blocs sont les pages, les tokens sont les octets, les requêtes sont les processus et la table de blocs est la table des pages.

La fragmentation externe disparaît, puisque tous les blocs ont la même taille. La fragmentation interne se limite au dernier bloc de chaque requête, soit au plus 63 tokens. Une requête de 1 200 tokens occupe 19 blocs et n'en gaspille que 16 tokens, environ 1 %.

Le nombre de requêtes simultanées devient une division. Pour une longueur totale L (prompt et réponse) :

$$
n_{\text{requêtes}} = \left\lfloor \frac{n_{\text{blocs}}}{\lceil L / 64 \rceil} \right\rfloor
$$

Notre estimation de 5,1 Go donne environ 540 blocs pour Qwen3-8B. Le log de l'article 2 en comptait 10 048 pour Qwen2.5-1.5B.

| Payload                        | Blocs par requête | Qwen2.5-1.5B | Qwen3-8B    |
| ------------------------------ | ----------------- | ------------ | ----------- |
| `decode` (200 + 1 000 tokens)  | 19                | 528 requêtes | 28 requêtes |
| `prefill` (2 000 + 100 tokens) | 33                | 304 requêtes | 16 requêtes |

Avec le petit modèle, le scheduler s'arrêtait à 256 requêtes (`max_num_seqs`) avant de manquer de place. Avec le gros, la mémoire devient la première limite.

## Que se passe-t-il maintenant quand le cache est plein ?

Il faut distinguer deux moments : l'admission d'une nouvelle requête et la croissance de celles qui tournent déjà.

À l'admission, le scheduler vérifie que le prompt entier tient dans les blocs libres[^7]. Sinon, la requête attend dans la queue et son TTFT s'allonge. La longueur de la réponse, encore inconnue, reste hors du contrôle.

Le scheduler accepte de ce fait plus de requêtes qu'il ne pourra en terminer ensemble. Quand une requête en cours réclame un bloc et qu'il n'en reste aucun, il en préempte une autre : la dernière arrivée. Ses blocs sont libérés et elle retourne dans la queue, à la première place : elle passera avant toutes les requêtes qui attendent. Son KV cache sera recalculé quand elle reprendra.

```mermaid
flowchart TB
  accTitle: Le parcours d'une requête quand le KV cache est plein
  W[Queue] --> Q{Le prompt entier tient-il ?}
  Q -->|non| W
  Q -->|oui| R[En cours]
  R --> B{Un bloc libre pour la suite ?}
  B -->|oui| R
  B -->|non| P[Préemption de la dernière arrivée]:::key
  P -->|blocs libérés| W
```

> [!tip] Pour un dev
> C'est l'overcommit de Linux. Le kernel promet plus de mémoire qu'il n'en a, en pariant que tous les processus ne la réclameront pas en même temps. Quand le pari échoue, l'OOM killer choisit une victime (via l'oom_score que l'on verra peut-être un jour dans un autre article sur k8s et le kubelet). vLLM est beaucoup plus clément : la requête préemptée reprend là où elle en était, au prix d'un recalcul.

Le recalcul (`RECOMPUTE`) est le mode par défaut de vLLM V1. L'alternative, copier les blocs vers la RAM du serveur puis les ramener (`SWAP`), coûte plus cher dans cette architecture d'après la documentation[^8]. Rien n'est perdu pour l'utilisateur, qui voit seulement le flux de tokens se figer.

Estimons maintenant ce prix. Une requête préemptée à 1 100 tokens doit refaire un prefill de 1 100 tokens. Au rendement mesuré dans notre lab précédent (47 TFLOPS), avec 16,4 GFLOP par token :

$$
t_{\text{recalcul}} \approx \frac{1\,100 \times 16{,}4 \ \text{GFLOP}}{47 \ \text{TFLOP/s}} \approx 0{,}4 \ \text{s}
$$

Ce temps de GPU est donc pris aux autres requêtes. Une préemption isolée passe inaperçue mais, répétées, les préemptions ressemblent au thrashing d'un système qui swappe : le GPU passe son temps à recalculer ce qu'il vient d'évincer.

## Le prefix caching : calculer une fois les débuts communs

Beaucoup de requêtes commencent par le même texte, comme le prompt système d'une application ou l'historique d'une conversation. Sans partage, chaque requête recalcule ce début et en garde sa propre copie. Le prefix caching évite les deux.

vLLM identifie chaque bloc plein par un hash, calculé à partir de ses tokens et du hash du bloc précédent[^9]. Deux blocs au même hash ont le même contenu et le même passé, ils sont interchangeables. À l'arrivée d'une requête, le scheduler hache son prompt bloc par bloc et s'arrête au premier inconnu. Tout ce qui précède est déjà calculé.

> [!tip] Pour un dev
> C'est la chaîne de commits de Git. Le hash d'un commit inclut celui de son parent : deux branches au même hash partagent toute leur histoire. Changer un caractère au début change tous les hash suivants.

Cette construction a une conséquence pratique. Une date ou un identifiant de session placé en tête du prompt système invalide tout ce qui suit. Ce qui varie se met à la fin.

Quand une requête se termine, ses blocs restent en mémoire, marqués comme réutilisables. vLLM les évince seulement quand il a besoin de place, en commençant par les moins récemment utilisés (LRU, Least Recently Used). Au sein d'une même requête, les derniers blocs partent en premier, car le début a plus de chances de resservir.

Le gain porte sur les deux ressources de l'article 2. Côté calcul, le prefill ne traite que la partie nouvelle du prompt. Côté capacité mémoire, un préfixe partagé n'est stocké qu'une fois. Le decode garde la même vitesse : chaque token de la réponse reste à produire.

La préemption en profite également. Une requête qui revient peut retrouver ses anciens blocs, s'ils n'ont pas été évincés entre-temps. Son recalcul est raccourci d'autant.

> [!danger] Pour les plus perspicaces
> Xoxo à mes amis bidouilleurs de root-me et feu n-pn.info et hwc-crew[^10] ! Nous avons là les conditions idéales d'une _cache-based timing side-channel attack_ qui, d'après mes recherches, ont mené à la [CVE-2025-46570](https://nvd.nist.gov/vuln/detail/CVE-2025-46570) et à l'excellent paper [InputSnatch](https://arxiv.org/abs/2411.18191).

## Le lab : prédictions et protocole

Le dossier `03-memory-baseline`, de notre repo lié à notre lab, relance la baseline avec Qwen3-8B et les réglages de l'article précédent. Nous ajoutons une option :

```text
--no-enable-prefix-caching
--enforce-eager
--max-model-len auto
```

Le modèle nous l'impose. vLLM exige que le KV cache puisse contenir au moins une requête de longueur maximale et refuse de démarrer dans le cas contraire[^11]. Avec 40 960 tokens de contexte pour 35 000 places, nous y sommes. La valeur `auto` retient la plus grande longueur qui tient.

Le dossier `03-memory`, cette fois, retire la première ligne, ce qui réactive le prefix caching :

```diff
- --no-enable-prefix-caching
  --enforce-eager
  --max-model-len auto
```

Aux charges `wildchat`, `prefill` et `decode` s'ajoute `prefix`, qui imite cinq applications avec chacune son prompt système : 5 préfixes de 1 536 tokens (24 blocs), 256 tokens propres à chaque requête et 128 tokens de réponse au maximum.

Sur cette charge, une requête occupe 30 blocs. Sans partage, il en tient 18. Avec partage, les cinq préfixes occupent 120 blocs une fois pour toutes et chaque requête n'en ajoute que 6 :

$$
\frac{540 - 120}{6} = 70 \ \text{requêtes, contre} \ \frac{540}{30} = 18
$$

Le taux de succès du cache se prédit aussi. Seule la première requête de chaque préfixe le calcule. Pour une concurrence c, le bench envoie 10 × c requêtes :

$$
\tau_{\max} = \frac{1\,536}{1\,792} \times \left(1 - \frac{5}{10\,c}\right)
$$

Cela donne 43 % à une requête et 85 % à 64. Il s'agit d'un maximum : deux requêtes de même préfixe arrivées ensemble peuvent le calculer chacune de leur côté.

Avant de lancer les deux runs, nous écrivons ce que nous pensons mesurer. Chaque ligne du tableau pose une question sur une charge. Les deux colonnes donnent notre réponse, sans puis avec le prefix caching.

| Question                                                                     | Charge    | Sans prefix caching                                         | Avec prefix caching                                   |
| ---------------------------------------------------------------------------- | --------- | ----------------------------------------------------------- | ----------------------------------------------------- |
| Combien de requêtes tiennent en même temps dans le KV cache ?                | `prefix`  | Environ 18                                                  | Environ 70                                            |
| Combien de temps attend-on le premier token (TTFT), avec une seule requête ? | `prefix`  | Environ 620 ms                                              | Environ 90 ms, si le prompt système est déjà en cache |
| À combien de requêtes simultanées le KV cache déborde-t-il ?                 | `decode`  | À 32, quand les réponses sont écrites aux quatre cinquièmes | À 32 également                                        |
| Combien de temps sépare deux tokens (TPOT), avec une seule requête ?         | `decode`  | Environ 50 ms, jamais moins de 27 ms                        | Pareil                                                |
| Que se passe-t-il au-delà de 16 requêtes simultanées ?                       | `prefill` | Les suivantes attendent dans la queue                       | Pareil                                                |

Deux précautions encadrent la mesure. Tous les paliers rejouent les mêmes prompts, puisque la graine est fixe. Le cache est vidé avant chacun d'eux, sinon un palier profiterait du travail du précédent. Le rapport compte aussi deux nouvelles grandeurs, les préemptions et le taux de succès du cache, lues dans les métriques de vLLM.

Le SLO ne change pas : un TTFT p95 sous 1 s et un TPOT p95 sous 50 ms. Il sera bien plus difficile à tenir. Le plancher théorique du decode passe de 5 à 27 ms par token et l'article 2 mesurait déjà 21 ms de plus que le sien, une énigme réservée au prochain article.

## Les résultats

Les deux runs se sont terminés sans une seule requête en échec, pour 3 h 46 de GPU et un peu moins de 4 dollars. Reprenons nos questions avec la mesure en face :

| Question                                                                    | Prédiction                            | Mesure                                                             |
| --------------------------------------------------------------------------- | ------------------------------------- | ------------------------------------------------------------------ |
| Combien de requêtes `prefix` tiennent en même temps, sans prefix caching ?  | Environ 18                            | 19                                                                 |
| Et avec le prefix caching ?                                                 | Environ 70                            | 64, le maximum envoyé par le bench, avec un KV cache rempli à 91 % |
| Combien de temps une requête `prefix` seule attend-elle son premier token ? | Environ 620 ms                        | Environ 460 ms                                                     |
| Et quand le prompt système est déjà en cache ?                              | Environ 90 ms                         | Environ 110 ms                                                     |
| À combien de requêtes simultanées `decode` fait-il déborder le KV cache ?   | 32                                    | 32                                                                 |
| Combien de temps sépare deux tokens de `decode`, avec une seule requête ?   | Environ 50 ms, jamais moins de 27 ms  | 35 ms                                                              |
| Que se passe-t-il au-delà de 16 requêtes `prefill` ?                        | Les suivantes attendent dans la queue | Une 17e entre, les suivantes attendent                             |

Les prédictions de mémoire sont les plus proches de la mesure. Nos plus gros écarts portent sur le temps. Nous avions repris les mesures faites avec Qwen2.5-1.5B et elles se transposent mal à un modèle plus gros : le prefill est plus rapide que prévu et le decode dépasse son plancher de 8 ms, contre 21 ms dans l'article 2.

Les tableaux complets sont dans le repo, [sans prefix caching](https://github.com/scombat/vllm-lab/blob/main/results/03-memory-baseline/summary.md) et [avec](https://github.com/scombat/vllm-lab/blob/main/results/03-memory/summary.md).

### La pression mémoire

Au démarrage, vLLM annonce 552 blocs, soit 35 328 tokens. Nous en attendions 540 : l'écart est de 2 %. Les chiffres de cette section viennent du run sans prefix caching.

![Occupation maximale du KV cache et nombre de préemptions par palier, sans prefix caching : le cache est plein à 32 requêtes pour decode et prefill, les préemptions s'envolent à 64 pour decode et wildchat.](./vllm-gestion-memoire-kv-cache/memory.svg "Occupation du KV cache et préemptions par palier")

`decode` montre l'overcommit à l'œuvre. À 32 requêtes, tous les prompts entrent sans difficulté, avec 4 blocs chacun. En fin de réponse, chaque requête en occupe 19 et le KV cache ne peut en loger que 29 (552 ÷ 19). Trois requêtes sont de trop à chaque vague de 32. Le bench envoie l'équivalent de dix vagues et vLLM compte 30 préemptions.

À ce palier, le prix reste modéré. Le TPOT p95 passe de 42 à 49 ms et le débit monte encore, de 379 à 636 tokens par seconde. Le goodput recule pourtant de 0,38 à 0,13 requête par seconde, car le TTFT p95 dépasse la seconde autorisée par notre SLO.

À 64 requêtes, nous retrouvons le thrashing : 854 préemptions pour 640 requêtes. Deux fois plus de requêtes simultanées rapportent seulement 18 % de débit. Le TPOT p95 double, à 102 ms, et le TTFT p95 atteint 31 s. Les conversations de `wildchat` suivent la même pente, avec 6 préemptions à 32 requêtes et 701 à 64.

`prefill` bloque dès l'admission. Un prompt de 2 000 tokens occupe 32 blocs et 17 prompts tiennent dans le KV cache, un de plus que prévu : le scheduler ne tient pas encore compte de la réponse. Chaque requête réclame ensuite un 33e bloc et la dernière arrivée est préemptée. Entre 32 et 64 requêtes, le débit ne bouge plus (environ 1,25 requête par seconde) et le TTFT p95 passe de 14 à 39 s.

Le recalcul coûte un peu moins cher que notre estimation. Le GPU traite ici un prompt de 2 000 tokens en 512 ms : reprendre une requête de 1 100 tokens demande environ 0,3 s au lieu de 0,4 s.

### Le préfixe commun

Le taux de succès du cache suit la formule : 42,9 % à une requête et 85,0 % à 64.

Sans partage, 19 requêtes `prefix` tournent ensemble et les autres attendent. Avec partage, les 64 requêtes du bench tiennent toutes dans un KV cache rempli à 91 %. Nos 70 places sont crédibles, il faudrait un palier de plus pour les vérifier.

![Charge prefix avec et sans prefix caching : 64 requêtes en cours au lieu de 19, un TTFT p95 de 4 s au lieu de 33 s au palier de 64 requêtes.](./vllm-gestion-memoire-kv-cache/prefix.svg "La charge prefix, avec et sans prefix caching")

À 64 requêtes simultanées, le serveur en termine 5,7 par seconde au lieu de 1,55, soit 3,7 fois plus. Le TTFT p95 tombe de 33 à 4 s. Notre SLO d'une seconde reste dépassé à partir de 16 requêtes : le prefix caching repousse la saturation sans la supprimer.

Ce run a aussi révélé un défaut de notre protocole. Nous avions demandé 128 tokens de réponse pour `prefix`, or le modèle peut s'arrêter avant. Les réponses font 80 tokens en moyenne et certaines se limitent à quelques tokens. La comparaison reste juste, puisque la moyenne est la même dans les deux runs à 64 requêtes. Le TPOT p95 et le goodput de cette charge sont en revanche inexploitables, nous les laissons de côté.

Le cache coûte-t-il quelque chose quand il ne sert pas ? Sur `prefill`, sans aucun début commun, le taux de succès est nul et les deux runs se tiennent à 3 % près. Nous n'avons mesuré aucun surcoût.

Les requêtes préemptées, elles, n'en ont pas profité. À 64 requêtes `decode`, nous comptons 858 préemptions avec le cache contre 854 sans, pour un débit presque identique (757 et 752 tokens par seconde). Notre hypothèse : quand la mémoire est pleine, les blocs libérés sont aussitôt repris par les autres requêtes.

## Ce que l'on en retient pour la production

**Dimensionner avant de lancer.** Le calcul tient en une ligne : la mémoire libre divisée par le prix d'un token multiplié par la longueur d'une requête. Il vaut mieux partir de la longueur p95 observée que du contexte maximal du modèle.

**Surveiller les préemptions.** La métrique `vllm:num_preemptions_total` doit rester stable. Si elle grimpe, la documentation propose de baisser `max_num_seqs`, qui remplace une préemption par une attente en queue, ou de répartir le modèle sur plusieurs GPU. Réduire le poids du modèle libère aussi de la place : ce sera le sujet de l'article sur la quantification.

**Laisser le prefix caching actif.** vLLM l'active par défaut. Son intérêt dépend du trafic et se suit avec le rapport entre `vllm:prefix_cache_hits_total` et `vllm:prefix_cache_queries_total`. Un taux faible avec un long prompt système signale souvent un élément variable placé trop tôt.

**Isoler les clients.** Un cache partagé laisse une trace mesurable : une réponse plus rapide révèle qu'un autre a déjà envoyé le même début de prompt. vLLM accepte un `cache_salt` par requête, ajouté au hash du premier bloc, qui réserve le partage aux requêtes de même sel[^12].

Ces chiffres valent pour un modèle dense en BF16 sur un seul GPU, avec des charges en partie synthétiques. Dans `decode` et `prefill`, toutes les réponses ont la même longueur, ce qui aggrave la pression : les requêtes d'une même vague grandissent ensemble et réclament leurs derniers blocs au même moment. Un trafic réel étale ces pics.

## Conclusion

La capacité d'un serveur vLLM se calcule par une division : la mémoire laissée par les poids, rapportée à celle qu'occupe une requête. PagedAttention rend ce calcul presque exact, en ramenant le gaspillage à moins d'un bloc par requête. Le prefix caching réduit ensuite le diviseur, puisqu'un début commun est payé une seule fois.

La mesure confirme ce calcul : 552 blocs pour 540 prévus et 3,7 fois plus de requêtes servies par seconde grâce aux préfixes communs. Nos prédictions de temps étaient moins bonnes (je me suis encore un peu trompé !).

Le prochain article sera consacré au scheduler et à son budget de tokens. Il retirera aussi `--enforce-eager`, pour chercher l'origine des millisecondes de trop dans le decode.

[^1]: C'est le comportement de vLLM v0.35.0 sur CUDA (extensible KV cache) : `gpu_memory_utilization` y vaut 1.0 par défaut. Une valeur plus basse retire de la place au KV cache. [Optimization and Tuning](https://docs.vllm.ai/en/stable/configuration/optimization/).

[^2]: Log du run de l'article 2 : 22,3 Gio visibles, 2,97 Gio pour le modèle chargé, 17,17 Gio de KV cache. Les poids de Qwen3-8B pèsent 16,38 Go d'après [l'index de ses fichiers](https://huggingface.co/Qwen/Qwen3-8B/raw/main/model.safetensors.index.json). Nous supposons les autres postes inchangés.

[^3]: [config.json de Qwen3-8B](https://huggingface.co/Qwen/Qwen3-8B/raw/main/config.json) : `num_hidden_layers`, `num_key_value_heads` et `head_dim`.

[^4]: Le nombre de têtes KV est un choix d'architecture. Avec la grouped-query attention, plusieurs têtes de requête partagent une même tête KV : Qwen3-8B a 32 têtes Q pour 8 têtes KV, ce qui divise son KV cache par quatre.

[^5]: Kwon et al., [Efficient Memory Management for Large Language Model Serving with PagedAttention](https://arxiv.org/abs/2309.06180), SOSP 2023. L'article compte à part l'espace réservé aux tokens à venir, qui finit par servir mais reste bloqué pendant toute la requête.

[^6]: Le log donne 643 072 tokens pour 10 048 blocs, soit 64 tokens par bloc.

[^7]: Option `scheduler_reserve_full_isl`, active par défaut dans [la configuration du scheduler](https://raw.githubusercontent.com/vllm-project/vllm/v0.35.0/vllm/config/scheduler.py) de vLLM v0.35.0. Pour une requête préemptée, le contrôle porte aussi sur les tokens déjà générés.

[^8]: [Optimization and Tuning, section Preemption](https://docs.vllm.ai/en/stable/configuration/optimization/). Le choix de la victime se lit dans [scheduler.py](https://raw.githubusercontent.com/vllm-project/vllm/v0.35.0/vllm/v1/core/sched/scheduler.py), pour la politique par défaut (premier arrivé, premier servi).

[^9]: S'y ajoutent, selon le cas, l'identifiant d'un adaptateur LoRA, le hash d'une image ou un sel. L'algorithme par défaut est SHA-256. [Automatic Prefix Caching](https://docs.vllm.ai/en/stable/design/prefix_caching/).

[^10]: Un clin d'œil particulier à mes amis perdus de vue de la cybersécu, à qui je repense encore souvent : MadHatter, kallimero, fr0g, aaSSfxxx, ex0ns, m4ke et tous ceux que je ne mentionne pas ici. J'espère que vous allez bien et que vos vies sont remplies de flags, de handshakes « jusqu'à ce que la mort vous sépare », de beaux **`fork()`** et de belles _privilege escalations_ dans vos carrières -- AppleSt0rm

[^11]: Contrôle `_check_enough_kv_cache_memory`, dans [kv_cache_planning.py](https://raw.githubusercontent.com/vllm-project/vllm/v0.35.0/vllm/v1/core/kv_cache_planning.py).

[^12]: La documentation présente `cache_salt` comme une protection contre les attaques temporelles (timing attacks). [Automatic Prefix Caching](https://docs.vllm.ai/en/stable/design/prefix_caching/).
