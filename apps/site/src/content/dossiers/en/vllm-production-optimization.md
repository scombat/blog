---
title: "Optimizing vLLM for production"
description: "A series of labs that takes vLLM from its default settings to a production configuration, with every optimization measured on a real GPU."
date: 2026-12-13
status: ongoing
showPlanned: true
planned:
  - Scheduling, batching and prefill optimization
  - Quantization
  - Speculative decoding
  - Parallelization and distributed inference
  - Disaggregated serving
  - Production architecture
  - Capacity planning and inference economics
tags: [vllm, inference, inference-optimization, llm]
translationOf: vllm-optimisation-production
sourceHash: efcddeb390683b9c
draft: false
---

Each post in this series picks up where the previous one left off, adds one optimization to vLLM and measures what it changes, on the same GPU and with the same workloads. The lab code lives in the [`scombat/vllm-lab`](https://github.com/scombat/vllm-lab) repository.
