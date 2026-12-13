---
title: "vLLM: architecture and measurement protocol"
description: "The path of a request through vLLM V1, from the API server to the GPU, and the method that will measure every optimization in the series."
date: 2026-12-13
tags: [vllm, inference, inference-optimization, llm]
dossier: vllm-production-optimization
episode: 1
translationOf: vllm-architecture-methodologie
draft: true
---

This lab aims to take **vLLM** from a first server started with its default settings to a configuration ready for production. Over the posts, we will explore different optimization methods, measure them and explain them.

## A tour of vLLM

vLLM is an open source engine for serving LLMs, born at UC Berkeley in 2023[^1]. It rests on an idea described in [its founding paper](https://arxiv.org/abs/2309.06180): PagedAttention, a way of managing the KV cache inspired by the virtual memory of operating systems.

It supports NVIDIA and AMD GPUs and other accelerators. This lab will stay on NVIDIA. Its direct competitor, SGLang, will get a post of its own.

> [!timeline] git log --reverse vllm
>
> - June 2023 · vLLM is born (UC Berkeley)
>   Public launch by the Sky Computing Lab at UC Berkeley.
>   [blog](https://vllm.ai/blog/2023-06-20-vllm)
> - Sept. 2023 · PagedAttention (SOSP 2023)
>   The founding paper describes a paged management of the KV cache.
>   [arXiv](https://arxiv.org/abs/2309.06180)
> - `o` July 2024 · Linux Foundation
>   UC Berkeley hands the project over to the Linux Foundation.
>   [pytorch.org](https://pytorch.org/projects/vllm/)
> - Jan. 2025 · vLLM V1
>   The core of the engine is rewritten: scheduler, KV cache and API server.
>   [blog](https://vllm.ai/blog/2025-01-27-v1-alpha-release)
> - `o` May 2025 · PyTorch Foundation
>   vLLM becomes one of the first two projects hosted by the foundation.
>   [blog](https://pytorch.org/blog/pytorch-foundation-welcomes-vllm/)
> - March 2026 · Model Runner V2
>   A new model runner, still to be enabled explicitly.
>   [blog](https://vllm.ai/blog/2026-03-24-mrv2)

### Internal architecture

```mermaid
flowchart TB
  accTitle: The path of a request through vLLM V1
  C[Client] -->|HTTP| A[API Server]
  A <-->|ZeroMQ| S
  subgraph E[Engine]
    S[Scheduler]:::key <--> K[KV Cache Manager]
    S --> X[Model Executor]
  end
  X --> W0[Worker GPU 0]
  X --> W1[Worker GPU 1]
```

#### API Server

Before optimizing anything, you need to know where a request goes. Since V1, vLLM splits the work between two processes[^2]. The first is the API server, compatible with OpenAI's: it receives requests, validates them, splits the text into tokens and sends the response back. The second is the engine, which computes the tokens on the GPU. The two exchange messages asynchronously over ZeroMQ. The server's work therefore does not slow down the computation.

#### Scheduler

On the engine side, everything starts with the scheduler. On each turn of the loop, it picks which requests move forward and by how many tokens, within a budget (s1d1-tantive does the same with a time budget: [see the code](https://github.com/scombat/s1d1-tantive/blob/ebbcfbaed1af3fb0c059dc29f6ea41bf221bf856/src/tantive/engine.py#L226-L234)). A new request joins the current iteration without waiting for the others to finish: this is continuous batching. V1 no longer separates reading the prompt from generating. For the scheduler, a request only has tokens already computed and tokens still to compute. A long prompt can therefore be spread over several turns, next to requests that are already generating (we built a simplified version for the s1d1-tantive inference engine: [see the code](https://github.com/scombat/s1d1-tantive/blob/ebbcfbaed1af3fb0c059dc29f6ea41bf221bf856/src/tantive/longprompt.py#L101-L143)).

#### KV Cache Manager

To decide, the scheduler asks the KV cache manager. The KV cache keeps the attention keys and values for the tokens already computed, so they are not recomputed for every new token. At startup, vLLM reserves part of the GPU memory and cuts it into fixed-size blocks. Each request receives blocks as it moves forward: this is PagedAttention. When no free blocks are left, a new request waits for its turn. Two requests that start with the same text can also share the same blocks: this is prefix caching, enabled by default in V1.

#### Model Executor & Workers

Once the requests are picked, the scheduler hands over to the model executor. It drives one worker per GPU. Each worker holds a model runner, which prepares the inputs and runs the model on its GPU. When the model fits on a single GPU, there is a single worker. When it is too large, it is split across several GPUs and each worker computes only part of it: this is tensor parallelism. At the end of the turn, the logits of the last token are turned into new tokens. The engine sends them back to the API server, which turns them back into text for the client.

## Methodology

To compare optimizations with one another, every measurement runs under the same conditions. The lab runs on a 24 GB NVIDIA A10G GPU, rented by the minute on Hugging Face Jobs, with the official `vllm/vllm-openai` image. The bench will run in the same job so that network latency does not skew the response times. We will use two models: Qwen2.5-1.5B-Instruct, small enough to leave room for the KV cache, and Qwen3-8B, which already fills the 24 GB well (a memory optimization only shows when memory runs short). The lab code will live in a separate repository, with one folder per post.

A server does not behave the same way depending on the requests it receives. The bench therefore replays three payloads. The first comes from real conversations: a sample of [WildChat-1M](https://huggingface.co/datasets/allenai/WildChat-1M), pulled from the Hub when the job starts with a pinned revision and seed, so that every optimization replays exactly the same requests. The second focuses on prefill: long prompts of about 2,000 tokens for 100-token responses. The third focuses on decode: prompts of about 200 tokens for 1,000-token responses. Our post on memory will add a fourth workload, with a shared prefix, to measure prefix caching.

### The measurement bench

For each payload, the bench increases the load step by step until the server saturates.

| Category           | Metrics                                           | Source                        |
| ------------------ | ------------------------------------------------- | ----------------------------- |
| Latency            | TTFT, ITL, TPOT, E2E latency                      | bench, vLLM `/metrics`        |
| Distribution       | `p50`, `p95`, `p99`                               | bench                         |
| Throughput         | input tok/s, output tok/s, req/s                  | bench, vLLM `/metrics`        |
| Quality of service | goodput (per our SLOs), error rate, timeouts      | bench                         |
| Memory             | VRAM, KV cache utilization, preemptions           | vLLM `/metrics`, `nvidia-smi` |
| Cache              | prefix cache hit rate                             | vLLM `/metrics`               |
| GPU                | SM utilization, memory bandwidth, power           | `nvidia-smi` or DCGM          |
| Economics          | tokens/joule, €/1M tokens, goodput/€              | computed (GPU price, power)   |
| Model quality      | benchmark score, degradation relative to baseline | lm-evaluation-harness         |

Our SLOs, which define goodput, target a p95 TTFT under 1 sec and a p95 TPOT under 50 ms.

## The baseline

The baseline is the starting point of our lab: `vllm serve` with every default optimization that can be turned off turned off, namely prefix caching (`--no-enable-prefix-caching`) and CUDA graphs (`--enforce-eager`). Chunked prefill cannot be turned off in V1[^3], so we will vary its budget to measure its impact.

Each post of the blog will then start from the state the previous one left, add its optimization and compare the results. Optimizations thus stack from one post to the next, up to a configuration worthy of a production environment.

The next post sets up the lab, measures this baseline and uses it to find where the bottlenecks are.

[^1]: [vLLM: Easy, Fast, and Cheap LLM Serving with PagedAttention](https://vllm.ai/blog/2023-06-20-vllm), the launch post (June 2023).

[^2]: [vLLM V1: A Major Upgrade to vLLM's Core Architecture](https://vllm.ai/blog/2025-01-27-v1-alpha-release) (January 2025).

[^3]: [vLLM V1 User Guide](https://docs.vllm.ai/en/stable/usage/v1_guide/) and, on the vLLM forum, [Why is chunked prefill always enabled in V1?](https://discuss.vllm.ai/t/why-is-chunked-prefill-always-enabled-in-v1/1628).
