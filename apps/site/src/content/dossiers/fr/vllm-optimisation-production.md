---
title: "Optimiser vLLM pour la production"
description: "Une série de labs pour amener vLLM de ses réglages par défaut à une configuration de production, chaque optimisation mesurée sur un vrai GPU."
date: 2026-12-13
status: ongoing
showPlanned: true
planned:
  - Scheduling, batching et optimisation du prefill
  - La quantification
  - Le speculative decoding
  - Parallélisation et inférence distribuée
  - Disaggregated serving
  - Architecture de production
  - Capacity planning et économie de l'inférence
tags: [vllm, inference, optimisation-inference, llm]
draft: false
---

Chaque billet de cette série part de l'état laissé par le précédent, ajoute une optimisation à vLLM et mesure ce qu'elle change, sur le même GPU et avec les mêmes charges. Le code du lab est dans le dépôt [`scombat/vllm-lab`](https://github.com/scombat/vllm-lab).
