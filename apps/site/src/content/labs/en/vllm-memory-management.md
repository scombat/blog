---
title: "vLLM: memory management"
description: "How many requests fit in 24 GB of VRAM: KV cache, PagedAttention, preemption and prefix caching in vLLM, calculated then measured with Qwen3-8B on A10G."
date: 2027-01-01
tags: [vllm, inference, inference-optimization, llm, gpu]
dossier: vllm-production-optimization
episode: 3
translationOf: vllm-gestion-memoire-kv-cache
sourceHash: e20f7a910ea9601f
draft: false
---

In the [previous article](/en/labs/vllm-inference-hardware-limits/), the KV cache never went over 48% usage. Here we move to Qwen3-8B, a model that fills the memory of our A10G, to see how vLLM manages it. By our calculations, there was still room for about 35,000 tokens of KV cache, versus 643,000 with the previous model.

In this article we will test two ideas:

- The number of requests a GPU can serve at the same time can be calculated before the server even starts.
- Sharing common prefixes can then multiply that number by almost four on our test workload.

We follow memory in the order vLLM hands it out: what takes up the VRAM, the cost of one cached token, the split into blocks, then how the scheduler reacts when the KV cache has no free block left. Prefix caching comes next, as the first optimization of our series. Each of our predictions will be checked against a measurement. (This time, I hope I don't get it wrong!)

## Where the 24 GB go

At startup, vLLM divides the VRAM between four items:

- the model weights, loaded once and fixed in size;
- the activations, i.e. the intermediate results of a forward pass, freed when it ends;
- the CUDA context and a small safety margin;
- the KV cache, which gets everything else.

The last item gets whatever is left. vLLM loads the weights and does a dry run. It then measures the memory still free and assigns it to the KV cache[^1]. It keeps that memory for as long as it runs, even with no requests. On a personal computer, Ollama or llama-swap is a better fit: Ollama unloads the model after 5 minutes of inactivity, llama-swap after a delay you configure. With Qwen2.5-1.5B, the log from episode 2 of our lab gives the exact breakdown. For Qwen3-8B, we reuse the same figures and change only the weights[^2].

| Item                              | Qwen2.5-1.5B (measured) | Qwen3-8B (estimate) |
| --------------------------------- | ----------------------- | ------------------- |
| Loaded weights                    | 3.2 GB                  | 16.5 GB             |
| Activations, CUDA context, margin | 2.3 GB                  | 2.3 GB              |
| KV cache                          | 18.4 GB                 | 5.1 GB              |
| KV cache, in tokens               | 643,072                 | ≈ 35k               |

> [!tip] For developers
> The weights play the role of the binary loaded in memory: their size is known and no longer changes. The KV cache is the heap: it grows with the number and length of the requests.

The space in bytes shrinks by a factor of 3.6, and the capacity in tokens by a factor of 18. The gap between the two comes from the price of a token, which is higher with the big model.

## The price of a cached token

The KV cache keeps two vectors per token and per layer: the key (K) and the value (V). For each new token, the model computes a query (Q) and compares it with the keys of all the previous tokens. It then reads their values in proportion to how well they match.

Picture one box per token. The key is the label stuck on it, the value is what is inside. The query is the question a token asks to find out which boxes to open. Take the sentence "The cat eats the mouse", read from left to right:

| Token | Key: its label | Value: what it passes on      | Query: what it looks for               | Relation found        |
| ----- | -------------- | ----------------------------- | -------------------------------------- | --------------------- |
| The   | determiner     | a noun follows the determiner | "What comes before me?"                | none, it is the first |
| cat   | animal name    | `animal` `feline` `domestic`  | "Which determiner goes with me?"       | cat → The             |
| eats  | action verb    | `action` `feeding` `present`  | "Who is doing the action?"             | eats → cat            |
| the   | determiner     | a noun follows the determiner | "Which verb is waiting for an object?" | the → eats            |
| mouse | animal name    | `animal` `rodent` `prey`      | "Which action concerns me?"            | mouse → eats          |

Let's follow "eats". Its query asks who is doing the action. The label on "cat" is the best answer, so the contents of its box count more than those of "The". The model now knows that it is the cat that eats.

Once "eats" has been processed, its query is no longer needed. Its key and value will be read again by "the", by "mouse" and by every token that follows. Those two are what the KV cache keeps, as its name suggests.

These labels are only a metaphor. In the model, Q, K and V are vectors of numbers, computed with weights learned during training. Each attention head learns its own kind of relation, far less readable than in this table. A word can also be split into several tokens.

> [!tip] For developers
> It is a similarity search in a vector database. The query is what we are looking for. Each row of the database maps a key to a value. The key serves as the index and the value holds the information to retrieve, such as `animal` and `feline` for "cat". The query is compared with all the keys and each row gets a similarity score.
>
> A vector database would sort these scores and return the best rows. Attention keeps them all and blends their values, each weighted by its score: "eats" gets a lot of "cat" and a little of "The". The KV cache is this table. It gains one row with each new token.

The size of this table can be worked out from the model's `config.json` file. For Qwen3-8B, with 36 layers, 8 KV attention heads and 128 dimensions per head, in BF16[^3]:

$$
m_{\text{token}} = 2 \times 36 \times 8 \times 128 \times 2 \ \text{bytes} = 147{,}456 \ \text{bytes} \approx 147 \ \text{KB}
$$

The first 2 counts K and V, the last one the bytes of a BF16 number. The same calculation gave 28.7 KB for Qwen2.5-1.5B, which has fewer layers (28) and above all fewer KV attention heads (2). The number of parameters does not appear in our formula: two models of the same size can have very different KV caches[^4].

A 4,000-token conversation therefore takes up 590 MB on Qwen3-8B. With 5.1 GB of KV cache, our GPU can hold about eight conversations of that size at the same time (5.1 GB ÷ 590 MB ≈ 8.6).

## KV cache fragmentation

The most direct method is to reserve one contiguous space per request, at the maximum allowed length. The server does not know in advance how many tokens the response will contain, so it plans for the worst case.

Let's apply it to Qwen3-8B, whose context goes up to 40,960 tokens:

$$
40{,}960 \times 147{,}456 \ \text{bytes} \approx 6.0 \ \text{GB}
$$

A single request would need more than the 5.1 GB available, even to answer "yes". A 1,000-token response to a 200-token prompt would use 3% of its reservation.

An operating system kernel, and my fellow duoquadragintians who also did the "KFS-3" project (Kernel From Scratch), know this problem very well: the kernel has to share the RAM between all the processes. If it gave each one a single contiguous chunk, the RAM would quickly fill up with unusable holes. This is fragmentation, and it takes two forms: internal and external. Internal fragmentation is the reserved space that stays empty inside an allocation, like our "yes" in its 6 GB reservation. External fragmentation is the free space between allocations, too broken up to fit a new one. The seminal vLLM paper measured them on the engines of the time: only 20.4% to 38.2% of the KV cache memory held actual tokens[^5].

The kernel has had a proven solution for decades: paged memory. It cuts the RAM into fixed-size pages (usually 4 KB on Linux) and hands them out on demand. A process believes it has one continuous space, while its pages are scattered across the RAM. The creators of vLLM started from this idea to manage VRAM (and it's truly brilliant!).

## PagedAttention: pages for the KV cache

PagedAttention applies the kernel's paged memory to the KV cache. vLLM cuts the KV cache into fixed-size blocks, 64 tokens in our configuration[^6]. A request gets a block when it needs one, anywhere in memory. A mapping table keeps track of the order of the blocks.

```mermaid
flowchart LR
  accTitle: The block table maps the logical blocks of a request to the physical blocks of the GPU
  subgraph R[Request A, 150 tokens]
    A0[Block 0: 64 tokens]
    A1[Block 1: 64 tokens]
    A2[Block 2: 22 tokens]
  end
  subgraph G[KV cache on the GPU]
    P7[Physical block 7]
    P2[Physical block 2]
    P9[Physical block 9]:::key
    L[Free blocks]
  end
  A0 --> P7
  A1 --> P2
  A2 --> P9
```

The original vLLM paper draws the analogy itself: blocks are pages, tokens are bytes, requests are processes and the block table is the page table.

External fragmentation disappears, since all the blocks are the same size. Internal fragmentation is limited to the last block of each request, i.e. 63 tokens at most. A 1,200-token request takes up 19 blocks and wastes only 16 tokens, about 1%.

The number of concurrent requests becomes a division. For a total length L (prompt and response):

$$
n_{\text{requests}} = \left\lfloor \frac{n_{\text{blocks}}}{\lceil L / 64 \rceil} \right\rfloor
$$

Our 5.1 GB estimate gives about 540 blocks for Qwen3-8B. The log from article 2 counted 10,048 for Qwen2.5-1.5B.

| Payload                        | Blocks per request | Qwen2.5-1.5B | Qwen3-8B    |
| ------------------------------ | ------------------ | ------------ | ----------- |
| `decode` (200 + 1,000 tokens)  | 19                 | 528 requests | 28 requests |
| `prefill` (2,000 + 100 tokens) | 33                 | 304 requests | 16 requests |

With the small model, the scheduler stopped at 256 requests (`max_num_seqs`) before running out of space. With the big one, memory becomes the first limit.

## So what happens when the cache is full?

The KV cache can run out of space when a new request arrives or while the running requests grow.

On admission, the scheduler checks that the whole prompt fits in the free blocks[^7]. If not, the request waits in the queue and its TTFT gets longer. The length of the response, still unknown, is left out of the check.

As a result, the scheduler accepts more requests than it can finish together. When a running request asks for a block and none is left, the scheduler preempts another one: the last to arrive. Its blocks are freed and it goes back to the front of the queue, ahead of all the waiting requests. Its KV cache will be recomputed when it resumes.

```mermaid
flowchart TB
  accTitle: The path of a request when the KV cache is full
  W[Queue] --> Q{Does the whole prompt fit?}
  Q -->|no| W
  Q -->|yes| R[Running]
  R --> B{A free block for what comes next?}
  B -->|yes| R
  B -->|no| P[Preemption of the last to arrive]:::key
  P -->|freed blocks| W
```

> [!tip] For developers
> This is Linux overcommit. The kernel promises more memory than it has, betting that the processes will not all claim it at the same time. When the bet fails, the OOM killer picks a victim (using the oom_score, which we may look at one day in another article on k8s and the kubelet). vLLM is much more lenient: the preempted request picks up where it left off, at the cost of a recomputation.

Recomputation (`RECOMPUTE`) is the default mode in vLLM V1. The alternative, copying the blocks to the server's RAM and then bringing them back (`SWAP`), costs more in this architecture according to the documentation[^8]. Nothing is lost for the user, who only sees the token stream freeze.

Now let's estimate that cost. A request preempted at 1,100 tokens has to redo a 1,100-token prefill. At the compute rate measured in our previous lab (47 TFLOPS), with 16.4 GFLOP per token:

$$
t_{\text{recompute}} \approx \frac{1{,}100 \times 16.4 \ \text{GFLOP}}{47 \ \text{TFLOP/s}} \approx 0.4 \ \text{s}
$$

This GPU time is taken from the other requests. A single preemption goes unnoticed but, when they pile up, preemptions look like the thrashing of a system that swaps: the GPU spends its time recomputing what it has just evicted.

## Prefix caching: computing shared prefixes once

Many requests start with the same text, such as an application's system prompt or the history of a conversation. Without sharing, each request recomputes this opening part and keeps its own copy. Prefix caching avoids both.

vLLM identifies each full block by a hash, computed from its tokens and the hash of the previous block[^9]. Two blocks with the same hash have the same content and the same history, so they are interchangeable. When a request arrives, the scheduler hashes its prompt block by block and stops at the first unknown one. Everything before it is already computed.

> [!tip] For developers
> This is Git's commit chain. The hash of a commit includes that of its parent: two branches with the same hash share their whole history. Changing one character at the beginning changes every hash that follows.

A date or a session identifier placed at the top of the system prompt therefore invalidates everything after it. It is better to put whatever varies at the end.

When a request finishes, its blocks stay in memory, marked as reusable. vLLM evicts them only when it needs space, starting with the least recently used (LRU). Within a single request, the last blocks go first, because the beginning is more likely to be useful again.

This saves both compute and memory: prefill processes only the new part of the prompt, and a shared prefix is stored only once. Decode runs at the same speed: every token of the response still has to be produced.

Preemption benefits too. A request that comes back can find its old blocks, if they have not been evicted in the meantime. Its recomputation is shortened accordingly.

> [!danger] For the sharpest readers
> Xoxo to my hacker friends from root-me and the late n-pn.info and hwc-crew[^10]! Here we have the ideal conditions for a _cache-based timing side-channel attack_ which, from what I found, led to [CVE-2025-46570](https://nvd.nist.gov/vuln/detail/CVE-2025-46570) and to the excellent paper [InputSnatch](https://arxiv.org/abs/2411.18191). A TTFT shorter than expected reveals that someone else has already sent a prompt that starts the same way.

## The lab: predictions and protocol

The `03-memory-baseline` folder, in our lab's repository, runs the baseline again with Qwen3-8B and the settings of the previous article. We add one option:

```text
--no-enable-prefix-caching
--enforce-eager
--max-model-len auto
```

The model forces it on us. vLLM requires the KV cache to hold at least one request of maximum length and refuses to start otherwise[^11]. With a 40,960-token context and room for only 35,000, that is our situation. The `auto` value picks the largest length that fits.

This time, the `03-memory` folder removes the first line, which turns prefix caching back on:

```text
--enforce-eager
--max-model-len auto
```

The `wildchat`, `prefill` and `decode` payloads are joined by `prefix`, which imitates five applications, each with its own system prompt: 5 prefixes of 1,536 tokens (24 blocks), 256 tokens specific to each request and 128 response tokens.

On this payload, a request takes up 30 blocks. Without sharing, 18 of them fit. With sharing, the five prefixes take up 120 blocks once and for all, and each request adds only 6:

$$
\frac{540 - 120}{6} = 70 \ \text{requests, versus} \ \frac{540}{30} = 18
$$

The cache hit rate can be predicted too. Only the first request of each prefix computes it. For a concurrency c, the benchmark sends 10 × c requests:

$$
\tau_{\max} = \frac{1{,}536}{1{,}792} \times \left(1 - \frac{5}{10\,c}\right)
$$

This gives 43% at one request and 85% at 64. It is a maximum: two requests with the same prefix that arrive together may each compute it on their own.

Before launching the two runs, we write down what we expect to measure. Each row of the table asks a question about one payload. The two columns give our answer, without and then with prefix caching.

| Question                                                               | Payload   | Without prefix caching                            | With prefix caching                                 |
| ---------------------------------------------------------------------- | --------- | ------------------------------------------------- | --------------------------------------------------- |
| How many requests fit in the KV cache at the same time?                | `prefix`  | About 18                                          | About 70                                            |
| How long do we wait for the first token (TTFT), with a single request? | `prefix`  | About 620 ms                                      | About 90 ms, if the system prompt is already cached |
| At how many concurrent requests does the KV cache overflow?            | `decode`  | At 32, when the responses are four-fifths written | At 32 as well                                       |
| How much time separates two tokens (TPOT), with a single request?      | `decode`  | About 50 ms, never less than 27 ms                | Same                                                |
| What happens beyond 16 concurrent requests?                            | `prefill` | The next ones wait in the queue                   | Same                                                |

Every level replays the same prompts, since the seed is fixed. The cache is emptied before each one, otherwise a level would benefit from the work of the previous one. The report also counts two new quantities, preemptions and the cache hit rate, read from vLLM's metrics.

The SLO does not change: a p95 TTFT under 1 s and a p95 TPOT under 50 ms. It will be much harder to meet. The theoretical floor of decode goes from 5 to 27 ms per token, and article 2 already measured 21 ms above its own, a puzzle saved for the next article.

## The results

All the runs finished without a single failed request, for 4 h 40 min of GPU time and a little under $5. Let's go back to our questions, this time next to the measurements:

| Question                                                                 | Prediction                         | Measurement                                      |
| ------------------------------------------------------------------------ | ---------------------------------- | ------------------------------------------------ |
| How many `prefix` requests fit at the same time, without prefix caching? | About 18                           | 19                                               |
| And with prefix caching?                                                 | About 70                           | 64 without preemption, up to 86 with preemptions |
| How long does a single `prefix` request wait for its first token?        | About 620 ms                       | About 450 ms                                     |
| And when the system prompt is already cached?                            | About 90 ms                        | About 100 ms                                     |
| At how many concurrent requests does `decode` overflow the KV cache?     | 32                                 | 32                                               |
| How much time separates two `decode` tokens, with a single request?      | About 50 ms, never less than 27 ms | 35 ms                                            |
| What happens beyond 16 `prefill` requests?                               | The next ones wait in the queue    | A 17th gets in, the next ones wait               |

Our memory predictions were good, our time predictions much less so. We had reused the measurements made with Qwen2.5-1.5B, and they do not carry over well to a bigger model: prefill is faster than expected and decode exceeds its floor by 8 ms, versus 21 ms in article 2.

The full tables are in the repository, [without prefix caching](https://github.com/scombat/vllm-lab/blob/main/results/03-memory-baseline/summary.md) and [with it](https://github.com/scombat/vllm-lab/blob/main/results/03-memory/summary.md).

### Memory pressure

At startup, vLLM reports 552 blocks, i.e. 35,328 tokens. We expected 540: the gap is 2%. The figures in this section come from the run without prefix caching.

![Peak KV cache usage and number of preemptions per level, without prefix caching: the cache is full at 32 requests for decode, prefill and prefix, and preemptions soar at 64 for decode and wildchat.](../fr/vllm-gestion-memoire-kv-cache/memory.svg "KV cache usage and preemptions per level")

`decode` shows overcommit at work. At 32 requests, all the prompts get in easily, with 4 blocks each. By the end of its response, each request takes up 19, and the KV cache can only hold 29 of them (552 ÷ 19). Each wave of 32 has three requests too many. The benchmark sends the equivalent of ten waves, and vLLM counts 30 preemptions.

At this level, the price stays moderate. The p95 TPOT goes from 42 to 49 ms and throughput still climbs, from 379 to 636 tokens per second. Goodput nevertheless drops from 0.38 to 0.13 requests per second, because the p95 TTFT exceeds the one second allowed by our SLO.

At 64 requests, this is the thrashing described earlier: 854 preemptions for 640 requests. Twice as many concurrent requests bring only 18% more throughput. The p95 TPOT doubles (102 ms) and the p95 TTFT reaches 31 s. The `wildchat` conversations go the same way, with 6 preemptions at 32 requests and 701 at 64.

`prefill` gets stuck right at admission. A 2,000-token prompt takes up 32 blocks and 17 prompts fit in the KV cache, one more than expected: the scheduler does not take the response into account yet. Each request then asks for a 33rd block and the last to arrive is preempted. Between 32 and 64 requests, throughput no longer moves (about 1.25 requests per second) and the p95 TTFT goes from 14 to 39 s.

Recomputation costs a little less than we estimated. Here the GPU processes a 2,000-token prompt in 512 ms: resuming a 1,100-token request takes about 0.3 s instead of 0.4 s.

### The common prefix

The cache hit rate follows the formula: 42.9% at one request and 85.0% at 64.

Without sharing, at most 19 `prefix` requests run together and the others wait. With sharing, all 64 requests of the level fit in a KV cache that is 92% full, without a single preemption. At 128 requests, it overflows: the scheduler runs up to 86 of them and we count 195 preemptions. With the 552 blocks measured, our formula gives 72 complete requests, between these two levels.

![The prefix payload with and without prefix caching: 64 running requests instead of 19 and a p95 TTFT of 4 s instead of 41 s at the 64 level; 86 running requests and 16 s at the 128 level.](../fr/vllm-gestion-memoire-kv-cache/prefix.svg "The prefix payload, with and without prefix caching")

At 64 concurrent requests, the server completes 5 per second instead of 1.25, four times as many. The p95 TTFT falls from 41 to 4 s and the p95 TPOT from 130 to 95 ms. Going up to 128 gains nothing: throughput plateaus and the p95 TTFT climbs back to 16 s.

Our SLO gives way long before memory does. With the cache, 95% of requests meet it at 4 concurrent requests and still 28% at 16, versus 50% and then none without the cache. From 32 on, no request meets it.

We also checked what the cache costs when it is of no use. On `prefill`, with no shared prefix at all, the hit rate is zero and the two runs are within 3% of each other: no visible overhead.

The cache changed almost nothing for the preempted requests. At 64 `decode` requests, we count 858 preemptions with the cache versus 854 without, for almost identical throughput (757 and 752 tokens per second). I think that, since memory is full, the other requests immediately take over the freed blocks. I have not verified it.

## What to take away for production

**Size before you launch.** The calculation fits on one line: the free memory divided by the cost of one request, i.e. the price of a token times the length of the request. It is better to start from the observed p95 length than from the model's maximum context.

**Watch preemptions.** The `vllm:num_preemptions_total` metric should stay stable. If it climbs, the documentation suggests lowering `max_num_seqs`, which replaces a preemption with a wait in the queue, or spreading the model over several GPUs. Making the model weights smaller also frees up space: that will be the subject of the article on quantization.

**Leave prefix caching on.** vLLM enables it by default. Its value depends on the traffic and can be tracked with the ratio between `vllm:prefix_cache_hits_total` and `vllm:prefix_cache_queries_total`. A low rate with a long system prompt often points to a variable element placed too early.

**Isolate clients.** A shared cache leaves a measurable trace: a faster response reveals that someone else has already sent a prompt that starts the same way. vLLM accepts a `cache_salt` per request, added to the hash of the first block, which restricts sharing to requests with the same salt[^12].

These figures hold for a dense model in BF16 on a single GPU, with partly synthetic workloads. Except in `wildchat`, all the responses have the same length, which makes the pressure worse: the requests of a given wave grow together and ask for their last blocks at the same moment. Real traffic spreads these peaks out.

## Conclusion

The capacity of a vLLM server comes down to a division: the memory left by the weights, divided by the memory one request takes up. PagedAttention makes this calculation almost exact, by bringing waste down to less than one block per request. Prefix caching then reduces the divisor, since a shared prefix is paid for only once.

The measurements confirm this calculation: 552 blocks for 540 expected, and four times as many requests served per second thanks to common prefixes. Our time predictions were not as good (I got it a bit wrong again!).

The next article will be devoted to the scheduler and its token budget. It will also remove `--enforce-eager`, to look for the origin of the extra milliseconds in decode.

[^1]: This is how vLLM v0.35.0 behaves on CUDA (extensible KV cache): `gpu_memory_utilization` defaults to 1.0 there. A lower value takes space away from the KV cache. [Optimization and Tuning](https://docs.vllm.ai/en/stable/configuration/optimization/).

[^2]: Log of the article 2 run: 22.3 GiB visible, 2.97 GiB for the loaded model, 17.17 GiB of KV cache. The Qwen3-8B weights take up 16.38 GB according to [the index of its files](https://huggingface.co/Qwen/Qwen3-8B/raw/main/model.safetensors.index.json). We assume the other items are unchanged.

[^3]: [Qwen3-8B config.json](https://huggingface.co/Qwen/Qwen3-8B/raw/main/config.json): `num_hidden_layers`, `num_key_value_heads` and `head_dim`.

[^4]: The number of KV heads is an architecture choice. With grouped-query attention, several query heads share one KV head: Qwen3-8B has 32 Q heads for 8 KV heads, which cuts its KV cache to a quarter.

[^5]: Kwon et al., [Efficient Memory Management for Large Language Model Serving with PagedAttention](https://arxiv.org/abs/2309.06180), SOSP 2023. The paper counts separately the space reserved for future tokens, which ends up being used but stays locked for the whole request.

[^6]: The log gives 643,072 tokens for 10,048 blocks, i.e. 64 tokens per block.

[^7]: `scheduler_reserve_full_isl` option, on by default in [the scheduler configuration](https://raw.githubusercontent.com/vllm-project/vllm/v0.35.0/vllm/config/scheduler.py) of vLLM v0.35.0. For a preempted request, the check also covers the tokens already generated.

[^8]: [Optimization and Tuning, Preemption section](https://docs.vllm.ai/en/stable/configuration/optimization/). The choice of the victim can be read in [scheduler.py](https://raw.githubusercontent.com/vllm-project/vllm/v0.35.0/vllm/v1/core/sched/scheduler.py), for the default policy (first come, first served).

[^9]: Depending on the case, the ID of a LoRA adapter, the hash of an image or a salt is added. The default algorithm is SHA-256. [Automatic Prefix Caching](https://docs.vllm.ai/en/stable/design/prefix_caching/).

[^10]: A special nod to my long-lost friends from the cybersecurity scene, who are still often on my mind: MadHatter, kallimero, fr0g, aaSSfxxx, ex0ns, m4ke and everyone I don't mention here. I hope you are doing well and that your lives are full of flags, of "till death do us part" handshakes, of beautiful **`fork()`** calls and of lovely _privilege escalations_ in your careers -- AppleSt0rm

[^11]: `_check_enough_kv_cache_memory` check, in [kv_cache_planning.py](https://raw.githubusercontent.com/vllm-project/vllm/v0.35.0/vllm/v1/core/kv_cache_planning.py).

[^12]: The documentation presents `cache_salt` as a protection against timing attacks. [Automatic Prefix Caching](https://docs.vllm.ai/en/stable/design/prefix_caching/).
