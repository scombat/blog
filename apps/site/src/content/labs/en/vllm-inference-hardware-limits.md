---
title: Inference and its hardware limits
description: "Why prefill hits the compute ceiling and decode hits the memory bandwidth ceiling: the roofline model applied to vLLM, then tested against measurements on an NVIDIA A10G."
date: 2026-12-14
tags: [vllm, inference, inference-optimization, llm, gpu]
dossier: vllm-production-optimization
episode: 2
translationOf: vllm-inference-contraintes-materielles
sourceHash: f13ec3678552fbca
draft: false
---

The [first article](/en/labs/vllm-architecture-methodology/) set up our lab: what vLLM does, the measurement protocol and the metrics we will track (TTFT, TPOT, goodput). What was left was to run a first measurement and see how to read it.

First of all: why does a vLLM server saturate, and where?
The answer comes down to one idea: a request goes through two phases that stress the GPU differently: prefill is limited by compute, decode by memory bandwidth.

We start with the theory: the path of a request, what prefill and decode cost, then the roofline model, which will let us predict where the limit lies before measuring. Each prediction will then be checked against a real measurement, on an NVIDIA A10G with Qwen2.5-1.5B.

## Anatomy of an inference request

Let's follow a request through vLLM: the client sends its prompt to the API. The text is split into tokens, then the scheduler puts the request in the next batch. The GPU runs the model, and each generated token is turned back into text (detokenization) and sent back to the client through streaming.

```mermaid
flowchart TB
  accTitle: Path of a request through vLLM
  A[Client] -->|HTTP| B[API]
  B --> C[Tokenization]
  C --> D[Scheduler queue]
  D --> E[Prefill]:::key
  E --> F[Decode, one token per step]:::key
  F --> G[Detokenization]
  G -->|streaming| H[Client]
```

These steps do not all weigh the same! HTTP transport and tokenization are counted in microseconds or milliseconds. The longest part happens almost entirely on the GPU, in the model's forward passes.

A forward pass does two things:

- it reads all the model weights from GPU memory;
- it performs about $2N$ operations per processed token ($N$ being the number of parameters[^1]; for Qwen2.5-1.5B, $N$ is 1.54 billion).

So each token costs about 3 billion operations, and each pass reads 3.08 GB of BF16 weights again.

The metrics from the first article now make sense. TTFT is the sum of four delays:

- network transport;
- tokenization;
- waiting in the scheduler queue;
- and finally prefill.

It is the equivalent of the TTFB of a streamed HTTP response. TPOT and ITL then measure decode, the interval between two tokens.

In our lab, the benchmark runs on the same machine as the server: network time is irrelevant and tokenization stays negligible. Queue wait is zero as long as the load stays under the scheduler's limit, but we will see that it can dominate everything once that limit is crossed. In production, the network, the load balancer and the tokenization of long prompts add up: our numbers are a best-case floor, not representative of production.

## Tokenization, prefill and decode

Before it enters the model, the text becomes a sequence of integers: the tokens. A token is about 0.75 of a word in English, often less in French[^2]. So our payloads look like this: 2,000 input tokens for the prefill payload, 1,000 output tokens for the decode payload.

Prefill processes the prompt. All its tokens go through a single forward pass, in parallel (i.e. one big matrix multiplication over the whole prompt). It fills the KV cache and produces the first token of the response. Its cost grows with the length of the prompt.

The decode phase produces the response, one token per forward pass and per request. Each token depends on the previous one: so there is no way to parallelize within a request. We can, however, group several requests into the same pass: that is batching.

> [!tip] For developers
> Decode is a loop where each iteration depends on the previous one. Batching plays the same role as a batch of SQL queries: an expensive read, here the read of all the weights, is amortized over several requests.

The KV cache keeps the attention keys and values of every token already processed, so they are not recomputed at each step. The third article will be dedicated to it. Let's keep one number in mind here: on our A10G with Qwen2.5-1.5B, vLLM reserves room for 643,072 tokens of KV cache. In other words, memoization: compute is traded for memory, in capacity as well as in bandwidth.

Finally, prefill and decode share the same batch: the prefills of new requests are interleaved with the decode steps of running requests. vLLM splits long prefills into chunks (chunked prefill, on by default) to limit this interference, without removing it[^3].

## FLOPS, memory bandwidth and arithmetic intensity

A GPU offers two resources that matter to us here. The first is compute, measured in FLOP/s (floating-point operations per second). The second is memory bandwidth: the number of bytes per second the GPU can move between its VRAM and its compute cores. It should not be confused with memory capacity, the size of the VRAM, which we come back to in the third article.

> [!tip] For developers
> This is the CPU-bound / I/O-bound distinction. Compute plays the role of CPU time, bandwidth that of RAM read and write throughput.

Our NVIDIA A10G (Ampere architecture) has 24 GB of GDDR6 at 600 GB/s and 125 TFLOPS of dense FP16/BF16 on its Tensor Cores (according to AWS)[^4].

To know which of the two resources limits a computation, we look at its arithmetic intensity: the number of operations performed per byte read from memory, in FLOP/byte. A `grep` over a large file does very little work per byte read; a video encoder does a lot.

Let's apply it to our model. In BF16, its weights take $1.54 \times 10^9 \times 2 \text{ bytes} = 3.08 \text{ GB}$.

For the decode of a single request, it takes about $2N$ operations for $2N$ bytes of weights read:

$$
i_{\text{decode}} \approx \frac{2N}{2N} = 1 \ \text{FLOP/byte}
$$

For the decode of $B$ batched requests, the weights are read only once for the whole batch:

$$
i_{\text{decode}} \approx \frac{2N \cdot B}{2N} = B \ \text{FLOP/byte}
$$

For the prefill of a 2,000-token prompt, each weight read is used 2,000 times:

$$
i_{\text{prefill}} \approx \frac{2N \times 2{,}000}{2N} = 2{,}000 \ \text{FLOP/byte}
$$

This calculation only counts the reading of the weights. But at each decode step, each request also reads its KV cache, whose size grows with the context. Writing $M_{kv}$ for the KV cache read per request and per step, the formula becomes[^5]:

$$
i_{\text{decode}} \approx \frac{2N \cdot B}{2N + B \cdot M_{kv}}
$$

When $B \cdot M_{kv}$ becomes comparable to $2N$, the intensity stops growing like $B$ and levels off toward $2N / M_{kv}$. For us, $M_{kv}$ is about 20 MB on the decode payload: the intensity reaches ≈ 45 FLOP/byte at 64 requests (instead of 64) and ≈ 96 at 256 requests (instead of 256). At 256 requests, we already read more KV cache (≈ 5.1 GB) than weights (3.08 GB).

Next, we compare these intensities with the GPU's. The ridge point is the ratio between its two resources, i.e. the ratio at which a program stops waiting on memory and starts waiting on compute:

$$
\frac{125 \ \text{TFLOP/s}}{600 \ \text{GB/s}} \approx 208 \ \text{FLOP/byte}
$$

Below it, bandwidth is the limit; above it, compute is. Decode, between 1 and about a hundred FLOP/byte, is therefore on the memory side. Prefill, around 2,000, is on the compute side.

## Compute-bound and memory-bound

With these orders of magnitude, we can predict how the server will behave before running a single measurement. Here are the predictions, and what the lab measured against them.

|                       | Estimate (a priori)               | Measurement                            |
| --------------------- | --------------------------------- | -------------------------------------- |
| Decode, 1 request     | ≈ 5 ms per token                  | 26 ms per token                        |
| Decode, scaling up    | almost free below the ridge point | near-linear throughput to 256 requests |
| Prefill, 2,000 tokens | ≈ 50 ms                           | p95 TTFT of 131 ms                     |
| Prefill, saturation   | limited by compute                | ≈ 5.5 req/s, GPU at 90%, 240 W         |

Decode first. Each token requires reading the 3.08 GB of weights again, which takes at least:

$$
t_{\min} = \frac{3.08 \ \text{GB}}{600 \ \text{GB/s}} \approx 5 \ \text{ms}
$$

We measure 26 ms with a single request, which means about 20% of the bandwidth is used. So memory is not the real bottleneck yet; something else dominates. My hypothesis is the CPU overhead of `--enforce-eager` mode, which we kept in the baseline. We deliberately leave it open: the fourth article, on CUDA graphs, should settle it with a measurement.

The batching prediction, on the other hand, holds. As long as the intensity stays below the ridge point, adding requests to the batch costs almost nothing, since the weights are read anyway. Throughput goes from 38 to 6,657 tokens/s between 1 and 256 requests, while TPOT (the time between two tokens of the same response) only goes from 26 to 39 ms.

Prefill next. A 2,000-token prompt requires $2{,}000 \times 3.08 \text{ GFLOP} \approx 6.2 \text{ TFLOP}$, which takes at best:

$$
t_{\text{prefill}} = \frac{6.2 \ \text{TFLOP}}{125 \ \text{TFLOP/s}} \approx 50 \ \text{ms}
$$

We measure a p95 TTFT of 131 ms with a single request[^6]. Under load, prefill saturates around 5.5 requests per second: about 11,000 prompt tokens per second, i.e. ≈ 34 effective TFLOPS and 27% of peak compute. The GPU is then 90% utilized and draws 240 W: compute is indeed the limit.

The same GPU is therefore both underused and saturated, depending on the phase.
Put another way: decode is I/O-bound and prefill CPU-bound, on the same machine and sometimes in the same batch! That is what makes it worthwhile to mix the two phases in a batch and, later in our lab, to split them across different GPUs (disaggregated serving).

## The roofline model

The roofline model is a performance model that gives, for a given piece of hardware, the maximum speed a computation can reach depending on its arithmetic intensity. Its name comes from the shape of its curve, a roof, and it brings everything above together in a single chart[^7]:

- on the x-axis, arithmetic intensity;
- on the y-axis, attainable performance in FLOP/s;
- both on a logarithmic scale.

The GPU's ceiling has two parts: a slope, set by bandwidth, then a plateau, set by compute. The two meet at the ridge point.

$$
P_{\max}(i) = \min\left(125 \ \text{TFLOP/s},\ i \times 600 \ \text{GB/s}\right)
$$

> [!tip] For engineers
> It is the throughput ceiling of a program given its compute-to-I/O ratio. On the slope, it is I/O-bound; on the plateau, CPU-bound. A measured point far below the curve points to another bottleneck: software overhead, synchronization, kernel launches.

![Roofline of the NVIDIA A10G, with a logarithmic scale on both axes: the bandwidth slope meets the compute plateau at the ridge point, around 208 FLOP/byte. The decode points, from 1 to 256 requests, stay far below the slope; the prefill point sits below the plateau.](../fr/vllm-inference-contraintes-materielles/roofline.svg "The A10G roofline and our measured points")

Let's place our measurements. Each decode point corresponds to one load level, placed with the formula that accounts for the KV cache. With a single request, it reaches 20% of the ceiling, 25% at 64 requests and 36% at 256 requests, at an intensity of 96 FLOP/byte, still far from the ridge point. The 2,000-token prefill, for its part, sits below the plateau, at 47 TFLOPS, or 38% of peak.

The chart tells us two things. First, decode stays far below the slope: bandwidth is not the real bottleneck, which again points to software overhead. Second, the gap narrows as the batch grows, a sign that this per-step overhead weighs less and less once spread over more requests.

This model remains an order-of-magnitude tool. It ignores the attention computation and kernel launch overheads, and it assumes each piece of data is read only once. It tells us how far below the curve a point sits, not why.

## The lab: setup, baseline and bottlenecks

Time for practice. The lab lives in a public repository, [`vllm-lab`](https://github.com/scombat/vllm-lab)[^8], designed to be run identically by anyone. It contains a `justfile`, the shared code in `common/` (payload generation, probe, report, charts) and one settings folder per article. For convenience, each measurement runs in a Hugging Face job on an A10G, with the `vllm/vllm-openai:v0.35.0` image pinned, and results are written to a bucket.

A single command runs all the measurements of the article:

```bash
just run 02-inference-limits
```

The core of the lab is the `serve.args` file of each folder: the options passed to `vllm serve`. From one article to the next, only this file changes, and its diff says exactly what we are about to test. Here, the baseline:

```text
--no-enable-prefix-caching
--enforce-eager
```

Prefix caching is turned off so that every request pays for its full prefill, and eager mode disables CUDA graphs: we start from the most bare-bones configuration possible. As we said before, the model is Qwen2.5-1.5B-Instruct, at temperature 0: it always picks the most likely token, which removes the randomness of sampling. The same prompts thus produce, give or take, the same responses from one measurement to the next, and a difference between two articles comes from the setting under test, not from chance.

Three payloads are sent by `vllm bench serve`, at levels of 1 to 128 concurrent requests (up to 512 for decode: at 128 requests, it still had not saturated, with the GPU at 58% and the KV cache at 24%, so a second measurement pushed the load until decode hit its limit)[^9]:

- `prefill`: 2,000 random input tokens, 100 output tokens;
- `decode`: 200 input tokens, 1,000 output tokens;
- `wildchat`: 1,000 real first questions taken from the WildChat dataset[^10], with 1,024-token responses, between the two extremes.

Goodput counts the requests that meet our SLO, i.e. a TTFT under 1 s and a TPOT under 50 ms. During each level, a probe records the GPU utilization, its power draw and vLLM's internal metrics (running requests, KV cache usage) every 5 s.

![p95 latencies per concurrency level for the three payloads, with the SLO thresholds: the prefill TTFT crosses 1 s from 32 requests, the decode TTFT explodes at 512.](../fr/vllm-inference-contraintes-materielles/latency.svg "p95 latencies and SLO thresholds")

![Output tokens per second by concurrency: decode rises almost linearly up to 256 requests then plateaus, prefill plateaus around 32 requests.](../fr/vllm-inference-contraintes-materielles/throughput.svg "Throughput per level")

![Goodput per level, i.e. the requests per second that meet the SLO: prefill goodput collapses at 32 requests, decode goodput drops to zero at 512.](../fr/vllm-inference-contraintes-materielles/goodput.svg "Goodput per level")

Prefill saturates first. Up to 16 concurrent requests, goodput follows the load and reaches 3.6 req/s. At 32, the p95 TTFT goes over 1.9 s and goodput collapses to 0.4 req/s, while raw throughput levels off around 5.5 req/s. The GPU climbs to 90% and 239 W: it is compute-bound, as predicted.

Decode scales up to 256 requests, then flattens out. At 512, throughput no longer moves (6,630 tokens/s), but the p95 TTFT jumps to 39.5 s and goodput drops to zero. The limit is neither the GPU nor the memory, it is the scheduler: `max_num_seqs` defaults to 256, so half the requests wait in the queue. Queue time, seen at the start of this article, becomes here the largest part of TTFT.

WildChat, between the two, meets the SLO up to 128 requests: a p95 TTFT of 833 ms and 7.8 req/s within the SLO.

Finally, the KV cache never went over 48% usage. Memory capacity is not a limit with a 1.5-billion-parameter model: there is room left for many more requests. That is why we will move to a much bigger model in the next article!

That leaves the decode puzzle: 26 ms per token with a single request, versus 5 ms in theory. It will stay open until we get to CUDA graphs.

All the measurements, smoke tests included, cost about $2.20 of GPU time. The full table is in `results/02-inference-limits/summary.md`.

## Conclusion

An inference request lives two lives on the GPU. Prefill processes the whole prompt at once and hits the compute ceiling. Decode produces the response token by token and depends on memory bandwidth. With three numbers, the size of the model, the bandwidth and the peak compute, the roofline model told us which side each phase falls on before any measurement, and we confirmed it!

The lab also showed what theory does not say: the first real limit was neither compute nor memory but a scheduler setting (`max_num_seqs`). It also showed that decode with a single request runs five times slower than its theoretical floor. The hardware sets the ceiling, but it is often the software that decides how far below it we stay.

Our measurements leave two open questions, which the next two articles will address:

- the KV cache, which stayed under 48% usage with a 1.5-billion-parameter model: how vLLM handles it with PagedAttention, and what happens when a bigger model fills it;
- the 26 ms per token instead of 5. The fourth article will remove `--enforce-eager` to measure what CUDA graphs change.

In both cases, the method stays the same: a prediction, a single change in `serve.args`, and a measurement to settle it.

[^1]: Two operations per parameter and per token: one multiplication and one addition for each weight, in the matrix multiplications. The attention computation comes on top, but it stays small for contexts of a few hundred tokens.

[^2]: The ratio depends on the tokenizer and the language: vocabularies are built mostly from English text, and a French word usually splits into more tokens.

[^3]: The scheduler sets a token budget per step (`max_num_batched_tokens`). A prompt longer than this budget is processed over several steps, between which the running decodes keep moving forward.

[^4]: Figure reported for the A10G on AWS Builder Center, identical to NVIDIA's data sheet for the A10. The A10G draws up to 300 W (we measured 239 W) while the A10 is rated at 150 W: its real ceiling remains to be checked by measurement.

[^5]: Per token, the KV cache weighs $2 \text{ (K and V)} \times 28 \text{ layers} \times 2 \text{ KV heads} \times 128 \text{ dimensions} \times 2 \text{ bytes} \approx 28 \text{ KB}$. On the decode payload (200 input tokens, 1,000 output tokens), the average context is about 700 tokens, hence $M_{kv} \approx 20 \text{ MB}$.

[^6]: At 131 ms, this prefill runs at about 47 TFLOPS, or 38% of peak compute. TTFT also includes tokenization and queue time, negligible at one request.

[^7]: Samuel Williams, Andrew Waterman and David Patterson, "Roofline: An Insightful Visual Performance Model for Multicore Architectures", Communications of the ACM, 2009.

[^8]: MIT license.

[^9]: At each level, the benchmark sends ten times more requests than the target concurrency (from 10 to 5,120 requests), with a fixed seed.

[^10]: `allenai/WildChat-1M`, pinned to a specific revision: the first 1,000 questions of a sample shuffled with a fixed seed, masked conversations excluded.
