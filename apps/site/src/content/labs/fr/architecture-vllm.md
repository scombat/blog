---
title: "Comment vLLM fonctionne vraiment : architecture et méthode de mesure"
description: "Le parcours d'une requête dans vLLM V1, du serveur d'API au GPU, et la méthode qui servira à mesurer chaque optimisation de la série."
date: 2026-12-13
tags: [vllm, inference, optimisation-inference, llm]
dossier: vllm-optimisation-production
episode: 1
draft: true
---

Ce lab vise à amener **vLLM** d'un premier serveur lancé avec ses réglages par défaut jusqu'à une configuration prête pour la production. Nous allons explorer, au fil de nos billets, différentes méthodes d'optimisation, nous allons les mesurer et les expliquer.

## Tour d'horizon de vLLM

vLLM est un moteur open source pour servir des LLM, né à UC Berkeley en 2023[^1]. Il repose sur une idée décrite dans [son article fondateur](https://arxiv.org/abs/2309.06180) : PagedAttention, une gestion du KV cache inspirée de la mémoire virtuelle des systèmes d'exploitation.

Il est compatible avec les GPU NVIDIA, AMD et d'autres accélérateurs. Ce lab restera sur NVIDIA. Son concurrent direct, SGLang, aura un billet à part.

> [!timeline] git log --reverse vllm
>
> - juin 2023 · Naissance de vLLM (UC Berkeley)
>   Lancement public par le Sky Computing Lab de l'UC Berkeley.
>   [blog](https://vllm.ai/blog/2023-06-20-vllm)
> - sept. 2023 · PagedAttention (SOSP 2023)
>   L'article fondateur décrit une gestion paginée du KV cache.
>   [arXiv](https://arxiv.org/abs/2309.06180)
> - `o` juil. 2024 · Linux Foundation
>   L'UC Berkeley confie le projet à la Linux Foundation.
>   [pytorch.org](https://pytorch.org/projects/vllm/)
> - janv. 2025 · vLLM V1
>   Le cœur du moteur est réécrit : ordonnanceur, KV cache et serveur d'API.
>   [blog](https://vllm.ai/blog/2025-01-27-v1-alpha-release)
> - `o` mai 2025 · PyTorch Foundation
>   vLLM devient l'un des deux premiers projets hébergés par la fondation.
>   [blog](https://pytorch.org/blog/pytorch-foundation-welcomes-vllm/)
> - mars 2026 · Model Runner V2
>   Un nouveau model runner, encore à activer explicitement.
>   [blog](https://vllm.ai/blog/2026-03-24-mrv2)

### Architecture interne

```mermaid
flowchart LR
  accTitle: Le parcours d'une requête dans vLLM V1
  C[Client] -->|HTTP| A[API Server]
  A <-->|ZeroMQ| S
  subgraph E[Moteur]
    S[Scheduler]:::key <--> K[KV Cache Manager]
    S --> X[Model Executor]
  end
  X --> W0[Worker GPU 0]
  X --> W1[Worker GPU 1]
```

#### API Server

Avant d'optimiser quoi que ce soit, il faut savoir où passe une requête. Depuis la V1, vLLM sépare deux processus[^2]. Le premier est le serveur d'API, compatible avec celui d'OpenAI : il reçoit les requêtes, les valide, découpe le texte en tokens et renvoie la réponse. Le second est le moteur, qui calcule les tokens sur le GPU. Les deux échangent par messages, de façon asynchrone, avec ZeroMQ. Le travail du serveur ne ralentit donc pas le calcul.

#### Scheduler

Côté moteur, tout part de l'ordonnanceur (scheduler). À chaque tour de boucle (loop), il choisit quelles requêtes avancent et de combien de tokens, dans la limite d'un budget (s1d1-tantive fait de même avec un budget de temps : [voir le code](https://github.com/scombat/s1d1-tantive/blob/ebbcfbaed1af3fb0c059dc29f6ea41bf221bf856/src/tantive/engine.py#L226-L234)). Une nouvelle requête entre dans l'itération en cours sans attendre que les autres finissent : c'est le batching continu. La V1 ne distingue plus la lecture du prompt et la génération. Pour le scheduler, une requête a seulement des tokens déjà calculés et des tokens qui restent à calculer. Un long prompt peut donc être réparti sur plusieurs tours, à côté des requêtes qui génèrent déjà (nous avons fait une version simplifiée pour le moteur d'inférence s1d1-tantive : [voir le code](https://github.com/scombat/s1d1-tantive/blob/ebbcfbaed1af3fb0c059dc29f6ea41bf221bf856/src/tantive/longprompt.py#L101-L143)).

#### KV Cache Manager

Pour décider, le scheduler interroge le gestionnaire du KV cache (KV cache manager). Le KV cache garde les clés et les valeurs de l'attention pour les tokens déjà calculés, afin de ne pas les recalculer à chaque nouveau token. Au démarrage, vLLM réserve une part de la mémoire du GPU et la découpe en blocs de taille fixe. Chaque requête reçoit des blocs au fur et à mesure qu'elle avance : c'est PagedAttention. Quand il ne reste plus de blocs libres, une nouvelle requête attend son tour. Deux requêtes qui commencent par le même texte peuvent aussi partager les mêmes blocs : c'est le prefix caching, actif par défaut en V1.

#### Model Executor & Workers

Une fois les requêtes choisies, le scheduler passe la main au model executor. Celui-ci pilote un worker par GPU. Chaque worker porte un model runner, qui prépare les entrées et lance le calcul du modèle sur son GPU. Quand le modèle tient sur un seul GPU, il y a un seul worker. Quand il est trop gros, on le répartit sur plusieurs GPU et chaque worker n'en calcule qu'une partie : c'est le tensor parallelism. À la fin du tour, les logits du dernier token sont transformés en nouveaux tokens. Le moteur les renvoie au serveur d'API, qui les retransforme en texte pour le client.

## Méthodologie

Pour comparer les optimisations entre elles, chaque mesure se fait dans les mêmes conditions. Le lab tourne sur un GPU NVIDIA A10G de 24 Go, loué à la minute sur Hugging Face Jobs, avec l'image officielle `vllm/vllm-openai`. Le bench tournera dans le même job pour que la latence réseau ne fausse pas les temps de réponse. Nous utiliserons deux modèles : Qwen2.5-1.5B-Instruct, assez petit pour laisser de la marge au KV cache, et Qwen3-8B, qui remplit déjà bien les 24 Go (une optimisation de la mémoire ne se voit que si la mémoire manque). Le code du lab sera dans un dépôt à part, avec un dossier par billet.

Un serveur ne se comporte pas de la même façon selon les requêtes qu'il reçoit. Le bench rejoue donc trois payload. La première vient de vraies conversations : un échantillon de [WildChat-1M](https://huggingface.co/datasets/allenai/WildChat-1M), tiré du Hub au démarrage du job avec une révision et une graine figées, pour que chaque optimisation rejoue exactement les mêmes requêtes. La deuxième est axée sur le prefill : de longs prompts d'environ 2 000 tokens pour des réponses de 100. La troisième est axée sur le decode : des prompts d'environ 200 tokens pour des réponses de 1 000. Notre article sur la mémoire ajoutera une quatrième charge, avec un préfixe commun, pour mesurer le prefix caching.

### Le banc de mesure

Pour chaque payload, le bench augmente la charge par paliers jusqu'à saturer le serveur.

| Catégorie          | Métriques                                              | Source                           |
| ------------------ | ------------------------------------------------------ | -------------------------------- |
| Latence            | TTFT, ITL, TPOT, E2E latency                           | bench, vLLM `/metrics`           |
| Distribution       | `p50`, `p95`, `p99`                                    | bench                            |
| Débit              | input tok/s, output tok/s, req/s                       | bench, vLLM `/metrics`           |
| Qualité de service | goodput (selon nos SLO), taux d'erreur, timeouts       | bench                            |
| Mémoire            | VRAM, KV cache utilization, preemptions                | vLLM `/metrics`, `nvidia-smi`    |
| Cache              | prefix cache hit rate                                  | vLLM `/metrics`                  |
| GPU                | SM utilization, memory bandwidth, puissance            | `nvidia-smi` ou DCGM             |
| Économie           | tokens/joule, €/1M tokens, goodput/€                   | calculé (prix du GPU, puissance) |
| Qualité du modèle  | score de benchmark, dégradation relative à la baseline | lm-evaluation-harness            |

Nos SLO, qui définissent le goodput, visent un TTFT p95 sous 1 sec et un TPOT p95 sous 50 ms.

## La baseline

La baseline est le point de départ de notre lab' : `vllm serve` en coupant toutes les optimisations par défaut qui peuvent l'être, le prefix caching (`--no-enable-prefix-caching`) et les CUDA graphs (`--enforce-eager`). Pour le chunked prefill la V1 ne permet pas de le couper[^3] nous jouerons donc sur son budget pour relever les impacts.

Chaque billet du blog partira ensuite de l'état laissé par le précédent, ajoutera son optimisation et comparera les résultats. Les optimisations s'empilent ainsi d'un billet à l'autre, jusqu'à une configuration digne d'un environnement de production.

Le prochain post installe le lab, mesure cette baseline et s'en sert pour trouver où se situent les goulots d'étranglement.

[^1]: [vLLM: Easy, Fast, and Cheap LLM Serving with PagedAttention](https://vllm.ai/blog/2023-06-20-vllm), le billet de lancement (juin 2023).

[^2]: [vLLM V1: A Major Upgrade to vLLM's Core Architecture](https://vllm.ai/blog/2025-01-27-v1-alpha-release) (janvier 2025).

[^3]: [vLLM V1 User Guide](https://docs.vllm.ai/en/stable/usage/v1_guide/) et, sur le forum vLLM, [Why is chunked prefill always enabled in V1?](https://discuss.vllm.ai/t/why-is-chunked-prefill-always-enabled-in-v1/1628).
