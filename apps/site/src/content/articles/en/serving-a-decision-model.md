---
title: Serving a decision model under a latency constraint
description: "Serving a small model on the path of a request: the cost of a pass, admission control, long prompts, int8 quantization and sizing, applied to s1d1-tantive."
date: 2026-12-18
tags: [model-routing, inference, llm, classification, open-source]
dossier: s1d1-decide-before-you-infer
episode: 4
translationOf: servir-un-modele-de-decision
sourceHash: 0b4bf2ae70968658
seoTitle: Serving a model under a latency constraint
draft: false
---

A decision model adds one inference to the path of every request. This article shows how to serve S1D1 within a fixed deadline with [s1d1-tantive](https://github.com/scombat/s1d1-tantive), the server that runs it in production.

Its design rule fits in one sentence: a decision that arrives after its deadline is worth nothing. The service measures what a pass through the model costs on the machine it runs on. It then predicts how long each request will wait and immediately rejects the ones it cannot serve in time. The gateway that calls it then switches to its fallback.

One incident runs through the episode: a container that was too small and took routing out of service without triggering a single alert. The method that came out of it applies to any small model placed in front of a request, a classifier as much as a guardrail.

## 1. What a decision costs

The tantive images serve S1D1 as ONNX int8 with ONNX Runtime, on CPU. This format runs in a cloud container as well as on a homelab Mac. The model also exists in PyTorch and MLX for other uses.

### One pass at a time, on every core

Two levels of threads live side by side in the service. A single worker thread schedules the passes: only one runs at any given moment. Inside that pass, ONNX Runtime spreads the computation of the operators over a thread pool that tantive sizes from the container's CPU quota. An active pass therefore uses every core granted.

Running two passes in parallel would make them compete for those cores. Each would finish later, at a moment that is hard to predict. I chose serialization to keep control of the queue and of latency. Concurrent passes or batching might give better throughput: I have not measured them.

This queue has a useful property: its wait can be computed.

### A cost model measured at startup

The service sums up the cost of a pass with a straight line:

```text
coût_ms = fixe_ms + par_token_ms × tokens
```

At startup, it classifies three synthetic texts of about 16, 256 and 1,024 tokens. Each text runs once untimed, then twice timed. The service keeps the shortest time of each text and fits the two coefficients by least squares. The shortest time approximates the nominal cost of a pass, free of the machine's noise. The flip side is an optimistic estimate: admission may predict a shorter wait than the real one. The readiness probe `/ready` returns 200 only after this fit.

The coefficients belong to the machine. On an M4 Max Mac, per replica:

| Variant | Fixed | Per token | 8 tokens | 180 tokens | 977 tokens | Memory |
| ------- | ----- | --------- | -------- | ---------- | ---------- | ------ |
| `full`  | 3 ms  | 0.20 ms   | 5 ms     | 33 ms      | 204 ms     | 2 GiB  |
| `small` | 2 ms  | 0.105 ms  | 3 ms     | 21 ms      | 106 ms     | 1 GiB  |

The three duration columns, the 8-token one included, are medians measured on prompts of these lengths. The two coefficients are a rounded fit of them. This line is an empirical approximation. It holds in the measured range, from 16 to 1,024 tokens, on this hardware and this runtime. The attention of a Transformer has a cost that grows faster than the length of the text. Over a 1,024-token window, the measured points stay close to the line.

The fit rests on three points. The service does not yet expose the gap between the predicted time and the measured time of a pass. Admission control depends on that prediction all the same: it is the first measurement to add.

## 2. Reject fast rather than answer late

A queue bounded by a number of requests treats a "hello" and a 1,000-token report the same way. tantive reasons in terms of committed work. It adds up three predicted durations:

$$
\widehat{T} = \widehat{T}_{\text{en cours}} + \sum_{i \in \text{file}} \widehat{T}_i + \widehat{T}_{\text{nouvelle}}
$$

![Two cases against an 800 ms deadline. In the first, the rest of the running pass, the queue and the new request add up to 620 ms: the request is admitted. In the second, they add up to 980 ms: the request is rejected with a 503.](../fr/servir-un-modele-de-decision/controle-admission.svg "Worked example: the durations are predictions of the cost model")

The first term is what remains of the running pass: its predicted cost minus the time already elapsed. The second adds the admitted passes that are waiting. The last is the cost of the incoming request, computed from its number of tokens.

The request is admitted when this total fits in the configured deadline, 800 ms by default. Otherwise the service returns a 503 with a `Retry-After` header without starting a pass. A second limit bounds the queue at 32 waiting requests.

Tokenization runs on its own threads, outside the inference queue. A rejection is therefore sent immediately, even while a long pass is running.

### Predicting the deadline without guaranteeing it

Admission predicts that the deadline will be met, without being able to promise it. A CPU quota throttled by the orchestrator in the middle of a pass lengthens a computation that was already admitted. The error of the cost line adds to it, as does the serialization of the HTTP response. The real latency is checked on the metrics of the service, described further down.

### What a 503 changes for the gateway

A classifier that fails fast lets the gateway apply its fallback right away. In LiteLLM, this fallback depends on the `classifier_fallback` setting: the router's default model or the internal heuristic.

Here is what I observed with LiteLLM 1.106.6 and the fallback set to the default model:

| Situation                       | Observed behavior                                                                 |
| ------------------------------- | --------------------------------------------------------------------------------- |
| Service slower than the timeout | A circuit breaker opens for 30 seconds. The first request pays the whole timeout. |
| Service stopped                 | Each request retries, then falls back within a few tens of milliseconds.          |
| 503 under load                  | Not provoked in these tests.                                                      |

The effect of a fast 503 on the circuit breaker remains a reading of LiteLLM's code. I have not demonstrated it experimentally, nor the heuristic fallback.

The service's deadline is set below the gateway's timeout. With 1,000 ms on the LiteLLM side, 800 ms leave room for the network round trip.

## 3. When the router stops routing

In a development environment, a 2,295-token prompt went to an expensive model. The gateway's routing log attributed the decision to its internal heuristic, the one that serves as a fallback. S1D1 had not been consulted.

Yet the service was answering its probes. No alert had fired.

### The diagnosis

The container had half a vCPU. At that size, the service predicted 2,838 ms for a full window of 1,024 tokens, against a deadline of 800 ms. Any prompt above roughly 290 tokens was rejected before entering the queue.

The gateway's configuration made things worse. A single failure there set the classifier aside for 300 seconds. The short prompts that followed went to the heuristic too.

My hypothesis was that length alone decided the rejection. I checked it with four prompts of the same register, calibrated at 118, 270, 422 and 1,006 tokens. I sent them to the gateway, then to the same image run locally. The gateway's decisions followed the length. Locally, the incident prompt scored 0.516: one tier below the one the heuristic had chosen.

### Degrading the decision rather than losing it

Three decisions came out of it.

**A warning at startup.** If a text that fills the input limit costs more than the deadline, the service writes it in its logs before receiving the first request.

**A computed input limit.** Set to `auto`, it keeps the largest number of tokens whose predicted cost fits in half of the deadline. A longer prompt is classified on its beginning and its end instead of being rejected. Half leaves a request room to wait behind another one of the same size.

This is controlled degradation. The service would rather decide on part of the text than decide nothing. The response reports it in a `truncated` field.

The limit reduces the rejections tied to length on an idle replica. It does not remove them in every case:

| Limit                     | Default value | What happens beyond it |
| ------------------------- | ------------- | ---------------------- |
| Deadline                  | 800 ms        | 503                    |
| Queue                     | 32 requests   | 503                    |
| Request body              | 2 MiB         | 413                    |
| Floor of the `auto` limit | 128 tokens    | Warning at startup     |

On a machine where 128 tokens already cost more than half of the deadline, the service starts with a warning and keeps shedding.

**A cache of the model's outputs.** An agent sends the user's turn again with every tool call. The cache answers these repeats without a pass, even when the queue is full.

### What the cache keeps

The cache is off by default. It is enabled by setting a lifetime in seconds and capped at 10,000 entries, beyond which the oldest is evicted.

The key is a SHA-256 of the text and of what the outputs depend on: the version of the service, the weights, the long-prompt policy and the input limit. The value holds the outputs of the model, never a tier. Tiers are recomputed on every request: the same entry serves two callers with different tier bounds. The first episode separated the characterization of a request from its use. The cache applies the same separation.

The cache keeps the digest and the outputs in the memory of the process. It writes neither the text nor the digest to a log or a metric. The optional capture of prompts is a separate mechanism, covered in the next episode. The digest of a short prompt can be recovered with a dictionary attack: a hash does not anonymize low-entropy text.

## 4. What to do with a prompt that is too long?

S1D1's window holds 1,024 tokens. A report pasted into a prompt exceeds it easily.

Take a 3,000-token prompt: a two-line instruction, a long log file, then a final question. Keeping the first 1,024 tokens loses the question. Keeping the last ones loses the instruction. I had first bet on cutting it into consecutive windows, each classified apart, with the highest score as the result. The hard part of a long prompt could be anywhere.

![A 3,000-token prompt made of an instruction, logs, then a question. head reads the first 1,022 tokens, head_tail the first 511 and the last 511, chunks four consecutive windows that overlap by 64 tokens.](../fr/servir-un-modele-de-decision/prompts-longs.svg "What each policy reads of a 3,000-token prompt, with tantive's default settings")

I compared these policies on 617 labeled prompts of more than 1,024 tokens:

| Policy      | What it reads                          | QWK (small) | QWK (full) | Windows per prompt |
| ----------- | -------------------------------------- | ----------- | ---------- | ------------------ |
| `head`      | The first 1,022 content tokens         | 0.480       | 0.569      | 1                  |
| `head_tail` | The first 511 and the last 511         | 0.539       | 0.612      | 1                  |
| `chunks`    | Consecutive windows, the highest score | 0.500       | 0.615      | 2.29               |

### What 617 prompts allow us to conclude

A paired bootstrap of 1,000 draws gives the 95% interval of each QWK difference:

| Difference             | small                   | full                    |
| ---------------------- | ----------------------- | ----------------------- |
| `head_tail` − `head`   | +0.059 [−0.007, +0.132] | +0.044 [−0.009, +0.105] |
| `chunks` − `head`      | +0.019 [−0.017, +0.063] | +0.046 [+0.010, +0.089] |
| `chunks` − `head_tail` | −0.039 [−0.085, +0.011] | +0.002 [−0.048, +0.046] |

Only one difference excludes zero: `chunks` over `head`, for the full variant. The advantage of `head_tail` over `head` has the same sign on both variants without being established. Between `head_tail` and `chunks`, these data do not settle the matter.

Cost settled it. `head_tail` reads a single window. `chunks` reads 2.29 on average on these prompts and up to 8. Admission control counts every window in the predicted cost: a long prompt under `chunks` is shed sooner.

This experiment is exploratory. The 617 prompts come from the validation and test sets of the model. The test set took part here in a design choice of the service, without touching training. An independent evaluation of the chosen policy remains to be done on real traffic.

`head_tail` is the default setting. `chunks` remains available for cases where the middle of the text matters.

## 5. Quantizing without breaking the model

Int8 quantization stores each weight in one byte. The full variant then weighs 310 MB and the small one 56 MB.

### When "hi" becomes an expert problem

On an x86 machine, the small variant gave "hi" a score of 1.0, the maximum. The same image on a Mac returned 0.01. The weights file was identical on both machines. Only the computation differed.

Dynamic quantization by default produces unsigned 8-bit activations and signed 8-bit weights. On an x86 processor without the VNNI extension, ONNX Runtime uses the VPMADDUBSW vector instruction, which adds two of these products into a signed 16-bit integer. The worst case exceeds that integer:

$$
255 \times 127 + 255 \times 127 = 64\,770 > 2^{15} - 1 = 32\,767
$$

The result saturates, with no error and no warning. The [ONNX Runtime documentation](https://onnxruntime.ai/docs/performance/model-optimizations/quantization.html) describes this case and proposes reducing the range of the weights to 7 bits with the `reduce_range` option. A weight then goes from −64 to +63, so 64 at most in absolute value:

$$
255 \times 64 + 255 \times 64 = 32\,640 \leq 32\,767
$$

![Worst sum of two products against the limit of a signed 16-bit integer, 32,767. With 8-bit weights it reaches 64,770 and saturates. With 7-bit weights it reaches 32,640 and fits.](../fr/servir-un-modele-de-decision/saturation-int8.svg "Unsigned 8-bit activations, signed 8-bit then 7-bit weights")

The weights are still stored in one byte. Their range shrinks; the file size does not change.

### The measurement

I compared the old file and the new one on 203 prompts, in one container per architecture. The reference is the non-quantized model of the same variant:

| Small variant      | Tier agreement on arm64 | Tier agreement on amd64 |
| ------------------ | ----------------------- | ----------------------- |
| Original int8      | 91.6%                   | 49.3%                   |
| Reduced-range int8 | 91.1%                   | 90.1%                   |

The incident appeared on an Azure Container Apps deployment: the score of 1.0 was first seen there. The measurement above reproduces it under other conditions: Docker Desktop's amd64 emulation, with AVX2 and without VNNI. I have not redone it on a real x86 machine.

All four variants are now quantized with this option, including those that did not saturate on these 203 prompts. The price measured on validation goes from 0 to 0.015 QWK point depending on the variant.

tantive's CI runs each image on amd64 and fails if "hi" leaves the lowest tier. This test guards against the return of this incident. Numerical parity across architectures would require a comparison on a set of prompts at every build.

## 6. From the score to the decision

Here is a call, on an image run locally:

```bash
curl -s localhost:8788/v1/systemone -H 'content-type: application/json' -d '{
  "state": "Write a Terraform module",
  "questions": {"tier": {"type": "choice", "criteria": {"TRIVIAL": "", "LOW": "", "MEDIUM": "", "HIGH": "", "EXPERT": ""}}}}'
```

```json
{
  "answers": {
    "tier": {
      "type": "choice",
      "choice": "MEDIUM",
      "probabilities": {
        "TRIVIAL": 0.005,
        "LOW": 0.214,
        "MEDIUM": 0.635,
        "HIGH": 0.139,
        "EXPERT": 0.008
      },
      "confidence": 0.407
    }
  },
  "usage": { "input_tokens": 7, "output_tokens": 0, "pieces": 1 },
  "routing": {
    "latency_ms": 4.5,
    "complexity_score": 0.485,
    "truncated": false,
    "pieces": 1
  }
}
```

This format, System One, is TypeSafe's. It is also the one LiteLLM's Auto Router sends to a self-hosted classifier.

### Three predictions, four questions

S1D1 produces three predictions. tantive draws four types of questions from them, two of which read the same complexity prediction:

| Model prediction       | Exposed question                                       | Answer                                           |
| ---------------------- | ------------------------------------------------------ | ------------------------------------------------ |
| Complexity, one output | Tier: a choice among a declared set of tiers           | The tier of the score and a probability per tier |
| Complexity, one output | Score: an ordered scale of 2 to 10 levels              | A position on the scale                          |
| Task, 19 outputs       | A choice among the 19 tasks of the model               | The most likely task                             |
| Tool need, one output  | A predicate named `needs_tools`, `tools` or `tool_use` | The probability that the prompt needs a tool     |

Any other question gets a 422 error whose message lists this catalog. A decision service that invented an answer to an unknown question would send requests to the wrong model without anyone seeing it.

### How does a score become probabilities?

S1D1 performs a regression: it returns a single number for complexity, 0.485 in the example. tantive builds the per-tier probabilities in four steps.

1. **The score.** It is the output of the model.
2. **The uncertainty.** The validation set holds 4,914 prompts, 64 of them without a complexity label. On the remaining 4,850, I measured how far the score deviates from the judge's label. This standard deviation, σ, is 0.1094 for the small variant. It is published with the weights.
3. **The probabilities.** The service places a bell curve of width σ on the score. The probability of a tier is the share of the bell that falls between its bounds.
4. **The confidence.** It is 1 minus the normalized entropy of these probabilities.

![Bell curve centered on the score 0.485 and cut by the tier bounds: TRIVIAL 0.5%, LOW 21.4%, MEDIUM 63.5%, HIGH 13.9% and EXPERT 0.8%.](../fr/servir-un-modele-de-decision/score-probabilites.svg "Score 0.485, σ = 0.1094 (small variant), bounds 0.2 / 0.4 / 0.6 / 0.75")

The example uses the bounds 0.2, 0.4, 0.6 and 0.75, those of tantive's main branch at revision `440b4fc`. The published version 0.9.0 has other bounds and returns other probabilities for the same score. The bell puts 63.5% of its mass in `MEDIUM` and 21.4% in `LOW`. A score that sits near a bound splits its mass between two tiers: at 0.59, `MEDIUM` gets 49.5% and `HIGH` 39.2%.

Two caveats apply. These probabilities come from a Gaussian error model: they are only as good as that assumption is for a given workload. The confidence measures how concentrated the distribution is. A confidence of 0.407 does not mean that the tier has a 40.7% chance of being the right one.

### Speaking the caller's format

The core turns a text into 21 outputs, then into answers from the catalog. Around it, adapters translate the request and the response:

| Format                     | For whom                                                    |
| -------------------------- | ----------------------------------------------------------- |
| System One                 | LiteLLM's Auto Router and any System One client             |
| OpenAI Decisions           | Clients written against this format, without LiteLLM        |
| chat-completions           | The versions of LiteLLM that have no self-hosted classifier |
| `/classify` in vLLM format | Tools that expect a vLLM classification endpoint            |
| `/predict` in TEI format   | Tools that expect a Text Embeddings Inference classifier    |

Each adapter is enabled by configuration. A route that is not mounted returns 404.

## 7. Sizing and observing a deployment

### An estimate of average capacity

The coefficients of the table in the first section come from a Mac. For a cloud vCPU, I multiply the cost by 3. This factor is a planning assumption drawn from a measurement on a single type of machine. The CPU generation and the granted quota shift it. The `ready` log line of the service gives the real coefficients of the container: they are the ones to trust.

Take 100 classifications per second at peak on one-vCPU replicas, with prompts of 150 tokens on average.

| Step                   | `small`                       | `full`                       |
| ---------------------- | ----------------------------- | ---------------------------- |
| Cost per pass          | 3 × (2 + 0.105 × 150) = 53 ms | 3 × (3 + 0.20 × 150) = 99 ms |
| Per-replica throughput | 19 requests per second        | 10 requests per second       |
| Replicas for the peak  | 100 / (19 × 0.7) → 8          | 100 / (10 × 0.7) → 15        |
| Total memory           | 8 GiB                         | 30 GiB                       |

This calculation estimates an average capacity. It says nothing about latency percentiles: two traffic patterns with the same mean length can fill the queue very differently. The distribution of lengths matters as much as their mean, as does the frequency of bursts. On the test prompts of the model, the median is 62 tokens and the 90th percentile 456.

The 0.7 factor keeps headroom for bursts. I deploy at least three replicas. This convention leaves capacity during an update. It does not cover the loss of a zone on its own.

The throughput to count is that of the calls to the classifier. With LiteLLM's `user_turn` mode, the router classifies the user's turn: an agent loop of twenty calls for one question costs one classification. According to LiteLLM's documentation, this mode classifies new requests and keeps the decision on continuation turns. This gain depends on that gateway setting. The cache, once enabled, further removes the repeated texts.

### What to watch in production

The incident in section 3 had one peculiarity: the service was available and routing almost never worked. Readiness probes do not see this case. The metrics of the service show it. tantive exposes them for Prometheus on `/metrics` and exports them over OpenTelemetry.

| Indicator                       | What it checks                                   | Where to read it                   |
| ------------------------------- | ------------------------------------------------ | ---------------------------------- |
| Request latency, queue included | That the deadline is met                         | `tantive_request_latency_seconds`  |
| Requests rejected with a 503    | How often the service sheds                      | `tantive_overloaded_total`         |
| Decisions on a truncated text   | The share of decisions made on a partial text    | `tantive_truncated_requests_total` |
| Prompt length                   | How the load evolves                             | `tantive_prompt_tokens`            |
| Cache hits and misses           | The passes avoided                               | `tantive_cache_hits_total`         |
| Decisions per tier              | The distribution of predicted tiers              | `tantive_decisions_total`          |
| Fallback rate                   | The share of traffic that escapes the classifier | The gateway                        |

A cache hit counts a response served from a stored entry or from the pass of an identical request in flight. A miss, counted in `tantive_cache_misses_total`, counts a pass started. The latency histogram holds only the requests served, cache responses included. Shed requests show up in the rejection counter.

Two measurements are missing from the service. The published latency merges the wait in the queue and the computation time. The gap between the predicted cost and the measured cost is not exposed, as the first section noted.

The fallback rate is read on the gateway side. It is the indicator that would have flagged the incident on the first day.

## 8. Verifying what you deploy

A service placed in front of every inference sees every prompt go by. The image that carries it must be verifiable by whoever deploys it. Each mechanism answers a distinct question:

| Mechanism                     | What it lets you verify                                 |
| ----------------------------- | ------------------------------------------------------- |
| Keyless cosign signature      | The image was signed by the repository's build workflow |
| SLSA level 3 provenance       | The image was built by this workflow, for this tag      |
| CycloneDX SBOM                | The inventory of the software components of the image   |
| Weight checksums              | The model files match the checksums pinned at build     |
| Weights shipped in the image  | Nothing is downloaded at startup                        |
| Prompt capture off by default | No text is kept without an explicit setting             |

The signature is verified with one command:

```bash
cosign verify ghcr.io/scombat/s1d1-tantive:<version>-small-onnx-int8 \
  --certificate-identity-regexp '^https://github.com/scombat/s1d1-tantive/\.github/workflows/build\.yml@refs/tags/v' \
  --certificate-oidc-issuer https://token.actions.githubusercontent.com
```

Provenance is verified separately, with another tool and on the image digest:

```bash
slsa-verifier verify-image ghcr.io/scombat/s1d1-tantive@sha256:<digest> \
  --source-uri github.com/scombat/s1d1-tantive --source-tag v<version>
```

The signature says who signed the image. The provenance attestation says from which source and by which workflow it was built.

The weight check can be rerun from the image itself:

```bash
docker run --rm --entrypoint python ghcr.io/scombat/s1d1-tantive:<version>-small-onnx-int8 \
  -m tantive.verify /model /model/checksums.json
```

This check compares the files of the image with the checksums the image ships. It demonstrates that the weights have not changed since the build. Their authenticity is verified separately, by comparing these checksums with those of the `checksums/` folder of the repository and with those the Hub publishes.

These mechanisms establish the integrity and the provenance of the artifacts. They do not prove the absence of vulnerabilities. Every build also goes through a Trivy scan for high and critical vulnerabilities that have a patch available.

The service can run without Internet access. Actually closing the network is a matter for the deployment.

## 9. What tantive does not do

tantive classifies. The choice of the model stays with the gateway, the workflow or the caller's code. I studied a mode where the service would relay the request to the chosen model itself, then set it aside: it would mean rebuilding a gateway, with provider keys to safeguard.

The images are built for CPU. I have not measured any GPU image for this service.

The highest tier remains the one the model knows least, as the previous episode showed. The documentation recommends placing the most capable model behind the last two tiers when a hard question served badly is costly.

The code is published under the Business Source License 1.1: non-production use allowed, production use by agreement, then Apache-2.0 four years after each release. The model is under Apache-2.0.

tantive can also keep the prompts it classifies so they can be labeled again, if whoever deploys it turns that on. The next episode follows this path on alliance, the community instance: what it collects and what it refuses to keep.
