---
title: "Running a community instance: collecting without keeping everything"
description: "Opening a free inference API that collects prompts: architecture, rate limiting, nodes with no inbound access, de-identification and bounded cost, applied to s1d1-alliance."
date: 2026-12-18
tags: [model-routing, inference, llm, classification, open-source]
dossier: s1d1-decide-before-you-infer
episode: 5
translationOf: exploiter-une-instance-communautaire
sourceHash: b5572498ce92217b
seoTitle: Running a community instance
draft: false
---

[alliance](https://github.com/scombat/s1d1-alliance) is the free public instance of S1D1, live since October 25, 2026 at [s1d1.qoo.gy](https://s1d1.qoo.gy). It is free because it is a community instance: a prompt sent to the service may be kept, de-identified, then retained as a candidate for retraining the model.

This article describes how I built it. An open API that collects text is designed from what it refuses to keep. Here: the IP address, the headers, the raw prompt beyond three days and any prompt that de-identification cannot cover. Everything else follows from that, from the architecture to the cost.

The repository holds everything that runs on this domain name and no secret. It is meant for anyone who opens an inference service to the public or wants to improve a model with its users' data.

## 1. What a user sees

A single name carries three paths:

| Path      | What answers                     | Role                                                |
| --------- | -------------------------------- | --------------------------------------------------- |
| `/`       | A static page                    | The terms, an online trial, the guides              |
| `/api/*`  | A Worker, then the tantive nodes | Classify a prompt, in tantive's call formats        |
| `/ingest` | A Worker                         | Receive the prompts that other instances contribute |

The nodes run [s1d1-tantive](https://github.com/scombat/s1d1-tantive), the server that carries S1D1. A call to the instance looks like a local call:

```bash
curl -s https://s1d1.qoo.gy/api/v1/systemone -H 'content-type: application/json' -d '{
  "state": "What is the capital of Australia?",
  "questions": {"tier": {"type": "choice", "criteria": {"SIMPLE": "", "MEDIUM": "", "COMPLEX": "", "REASONING": ""}}}}'
```

Access requires neither an account nor a key. I ruled keys out: they get shared like a URL and add state to manage. The API address and its guide appear on the page only after the visitor accepts that the texts sent are kept. The terms state that using the API counts as acceptance and forbid sending personal data to it. This acceptance covers the terms of use. The legal basis of the processing during the raw window is a separate question, which actually belongs to the site's privacy policy.

The instance serves the small variant of S1D1. The digest of the image it runs is published at `/status.json`. Two other routes keep prompts at home: the demo that runs in the browser without sending anything, and self-hosted s1d1-tantive, deployed by the user on their own network. The free instance is a way in and, as I have already raised in my previous articles, a good way to fill the gaps of my model: real prompts, close to those of the service's users, a possible source of agent messages and no longer only end-user ones, and also, I hope, in time, a large enough pool of "expert" prompts.

## 2. The architecture

Two paths cross the instance. Classification is synchronous: the caller waits for the answer. Collection is asynchronous: it happens after the answer, in batches.

```mermaid
flowchart TB
  accTitle: The two paths of the alliance instance, classification and collection
  subgraph sync["Classification, synchronous"]
    direction LR
    C[Client] --> W[Worker site] --> T[Cloudflare Tunnel] --> N[tantive node]
  end
  subgraph async["Collection, asynchronous"]
    direction LR
    I[Worker ingest] --> R[(Raw bucket, 3 days)] -. every 2 days .-> J[De-identification job] --> P[(Clean bucket)]
  end
  sync -. batches sent by the node .-> async
```

| Component              | Hosting                             | What it does                                                        |
| ---------------------- | ----------------------------------- | ------------------------------------------------------------------- |
| Page and Worker `site` | Cloudflare                          | Serves the page, filters the API paths, limits the rate, caches     |
| Worker `ingest`        | Cloudflare                          | Validates the contributed batches and writes them to the raw bucket |
| tantive nodes          | An Arm VM at Hetzner and my homelab | Classify the prompts, behind a Cloudflare Tunnel                    |
| Raw bucket             | Google Cloud Storage, Europe        | Keeps the received prompts for three days                           |
| De-identification job  | Cloud Run                           | Draws prompts at random every two days and cleans them              |
| Clean bucket           | Cloudflare R2, Europe               | Keeps the de-identified prompts                                     |

The whole infrastructure is described in Terraform, and that code is open: it is published in the repository, under the same license as the rest. The four accounts it needs are created by hand, once.

## 3. An open API, without an account

### A closed list of paths

The Worker `site` only lets the paths of the call formats through to the nodes. Everything else answers 404, `/metrics` included. The tunnel applies the same list on its side.

This double list matters the day the Worker can no longer run, for instance when its free quota is used up. The route is set to let requests through to the tunnel in that case. The cache and the rate limit are then lost, but the service still answers and no internal path is exposed.

The two paths fail in opposite directions. Classification fails open: without the Worker or without the limiter, the request still goes through. The node has a fixed price and tantive's load shedding still protects its capacity: past its deadline, it answers 503. Collection fails closed. A failed write returns a 503 to the sender, which will retry. A prompt that de-identification cannot cover is quite simply deleted.

### A cache in front of the nodes

Many calls to a public classification API look alike: "hello" comes back all the time. The Worker computes a SHA-256 of the request body and keeps the decision in cache under that key. A prompt already seen wakes no node and is not collected a second time.

### The rate limit that limited nothing

The page announced a limit of about 100 requests per 10 seconds per IP address. On opening day, I sent 430 requests from a single address. All of them were accepted.

The limit relied on the rate limiting mechanism of Cloudflare Workers. Its documentation states that the counters are approximate and kept separately in each Cloudflare location. It recommends a `Durable Object` for a strict limit. A Durable Object is a small single instance addressed by a name: all the calls for the same name reach the same place and the count there is exact.

The Worker now computes an HMAC of the IP address with a secret key, then queries the Durable Object that bears that name. The object holds two windows in memory, 30 requests per 10 seconds and 1,000 per hour. It writes nothing to disk. The count is exact as long as the object keeps its state in memory: an eviction resets it, which happens to a client that has stopped sending. The fingerprint of the address disappears with it.

The same test after this change: out of 40 requests, 30 get a 200 and 10 a 429 with a `Retry-After` header. The home page is still served in the meantime.

## 4. Nodes with no way in

The inference nodes are the only machines I administer. They are built so that there is actually nothing to administer on them (we like that).

- **No inbound port.** Each node opens an outbound connection to Cloudflare Tunnel. Its firewall has no inbound rule and its address stays hidden.
- **No SSH.** On the VM, the service is stopped and masked at installation. A node I cannot repair is destroyed then recreated by Terraform.
- **Images pinned by digest.** A file in the repository names the images that all nodes must run. Each node reads it again every fifteen minutes.
- **A signature verified before every start.** The update script checks the cosign signature of the tantive image. It refuses the whole file if it contains an unknown key, another registry, another repository or a reference without a digest.

This last point protects against an unauthorized change to the deployment file. An arbitrary image written in place of tantive would not carry the signature of its build workflow. The model weights are copied into this image at build time, from the Hugging Face commit pinned in the tantive repository, and verified file by file against their hashes: the signature therefore covers the model too. A node cannot serve weights other than the intended ones. The protection stops there: the cloudflared image is not signed by this project, only its registry is fixed.

## 5. The path of a collected prompt

The nodes of the instance send the prompts they classify to `/ingest`. A self-hosted tantive instance can contribute too, if whoever deploys it turns that on: sending is of course off by default.

### A public contract

The ingestion format is versioned and documented in the repository. A batch is an NDJSON file of at most 1 MiB and 500 lines, where a line carries an identifier, the prompt, the version of the accepted terms and the decision of the service if there is one.

The Worker also adds its source to each line. A shared secret tells the nodes of the instance apart from other contributors: without it, anyone could pose as a community node.

The labels sent by a contributor are not used for training. Ingestion is open: trusting external annotations would amount to inviting corpus poisoning. Only the text counts and the judge annotates it again. This new annotation protects against forged labels. It leaves poisoning through content untouched, for instance texts sent in bulk to steer the corpus.

### Three days for raw data

An accepted batch becomes an object in the raw bucket, in Europe. A lifecycle rule deletes it after three days. This deletion is asynchronous: the object becomes eligible at three days and disappears within the following hours. Soft delete is turned off on the bucket and versioning is not enabled: a deleted object is really gone. On the nodes, the local capture is kept for two days.

Two identities access this bucket, each with a single permission. The Worker's creates objects without being able to read them. The job's reads them. A third one can only start the job. CI authenticates through identity federation from GitHub, limited to the main branch of the repository: no service account key is stored for it.

Every two days, this job draws at random at most 5,000 prompts among those waiting. It cleans them, then writes the result to the clean bucket. The prompts not drawn are never kept: the three-day rule erases them.

### What remains of a prompt

A clean line holds the identifier, the capture day, the de-identified prompt, the source, the model revision, the version of the terms and the decision of the service. The IP address and the request headers are not in it. The capture time is reduced to the day. A clean line is a candidate for training. Its admission into a corpus is a separate decision, made after the new annotation.

## 6. De-identifying without promising anonymity

The repository calls this program anonymizer. I speak here of de-identification: it automatically removes the direct identifiers it recognizes, without demonstrating that the remaining text is anonymous in the sense of the GDPR. What it lets through stays in the corpus forever. It is built for recall: better to mask one word too many than one name too few.

An example of what it produces:

```text
Écris à Marie Dupont (marie.dupont@exemple.fr, 06 12 34 56 78) pour décaler la réunion.
Écris à [PERSON] ([EMAIL], [PHONE]) pour décaler la réunion.
```

Replacing these identifiers is no guarantee against re-identification. A context can point to someone without naming them, like a job in a small town. Confidential information with no personal data goes through the processing intact. So does a secret with no recognizable format: a short password written in clear text has neither a prefix nor entropy to flag it.

### Putting the text into a canonical form

Look-alike characters slip a value past a detector. A phone number written in mathematical digits or a zero-width space inserted in an email address escapes a regular expression.

The text is normalized before any reading: the NFKC form brings these variants back to ordinary characters and the invisible characters that split a word are removed. This normalized text is the one that is analyzed, then kept.

### Two models and validated patterns

Two families of detectors then read the prompt and their results are merged.

Names and postal addresses go to two GLiNER models. The first, `knowledgator/gliner-pii-base-v1.0` at commit 61726e0, is chosen for its score in English. The second, `urchade/gliner_multi_pii-v1` at commit 1fcf13e, relies on a multilingual encoder and recognizes Arabic, Persian, Chinese, Hebrew or Korean names. On 300 prompts of the S1D1 test set, the first marks a person in 79 prompts and the second in 117. Both run at a threshold of 0.5. These counts measure neither recall nor precision: these prompts have no annotated reference. I have not measured their overlap either, that is, the prompts one marks when the other misses them.

I also run all the prompts myself through a Qwen 3.8 running locally, to check that no personal information or PII remains in them. It is one more safety net, which I apply personally outside the automatic chain.

Fixed-format values go to patterns, each with its validation:

| Marker     | What it replaces                          | Validation                                       |
| ---------- | ----------------------------------------- | ------------------------------------------------ |
| `[EMAIL]`  | Email addresses, Unicode letters included | The top-level domain                             |
| `[PHONE]`  | International and national numbers        | The number of digits and the shape of the groups |
| `[IBAN]`   | IBAN numbers, with or without spaces      | The country's length and the mod 97 check        |
| `[CARD]`   | Card numbers of 13 to 19 digits           | The Luhn algorithm                               |
| `[SECRET]` | API keys, tokens and passwords            | Known prefixes, then entropy                     |

A string of at least 32 characters that mixes letters and digits with high entropy is treated as a secret. A hexadecimal key cannot be told apart from a hash: commit SHAs go with it. I accepted that price.

## 7. What the instance refuses to keep

The two models do not read all scripts equally well. A script is not a language: the Latin script carries French as well as Vietnamese, and the rule that follows reads characters. One test per script measures it: a made-up sentence contains a name and a postal address that the ensemble must mask.

| Script                  | Test result                              | Decision |
| ----------------------- | ---------------------------------------- | -------- |
| Latin, Greek, Hebrew    | Names and addresses masked               | Covered  |
| Arabic, Chinese, Korean | Names and addresses masked               | Covered  |
| Cyrillic                | A Russian address survives               | Dropped  |
| Japanese                | The name is masked, the address survives | Dropped  |
| Devanagari, Thai        | Nothing is masked by the models          | Dropped  |
| Any other               | Never tested                             | Dropped  |

A prompt that contains a single letter of an uncovered script is dropped whole. A name can fit in two letters: no threshold on their number would be safe.

This rule has a cost that I know. Applied to the S1D1 training corpus, it would drop 10.8% of the prompts, more than half of them in Cyrillic. The collected corpus leans toward the Latin script. A retraining on this corpus will inherit this bias: the languages of the dropped scripts will weigh less in it than in the initial training. It is a choice: privacy comes before coverage. These tests are reference tests: one made-up sentence per test language. They justify an admission policy without proving exhaustive coverage. A script becomes covered the day a test shows it.

## 8. Bounding the cost

The instance aims for a cost as close to zero as possible. Here are its cost items:

| Item              | Cost                             | What bounds it                                |
| ----------------- | -------------------------------- | --------------------------------------------- |
| The Hetzner node  | About €6 excluding tax per month | A fixed price                                 |
| The Workers       | Free                             | The daily quota, then the direct pass-through |
| De-identification | A few cents to a few euros       | A job of one hour at most every two days      |

### Why a job and a random draw?

De-identification first ran on every new object of the raw bucket. Its cost followed the traffic: anyone could drive it up by sending batches. The Google Cloud budget changed nothing, since a budget alert warns without stopping anything.

The scheduled job reverses the relation. It processes at most 5,000 prompts and stops cleaning after 55 minutes, whatever the volume received. The random draw is uniform over the waiting lines. It does not give a representative sample of all uses: the answers served from the cache are not collected and the dropped prompts are not in it.

The job runs on the odd days of the month, that is fifteen or sixteen runs. For fifteen: 75,000 prompts retained at most and 13 h 45 min of processing. Each run launches a single task, with no retry, with a one-hour timeout.

The job bounds the cost of the de-identification compute. It does not bound the rest of the infrastructure: ingestion keeps accepting batches, raw storage and its operations follow the traffic. At this volume they amount to cents.

Memory required a measurement. With its two models, the container peaks between 4.1 and 4.6 GiB. Set to 4 GiB, it was killed along the way. It has 8 GiB.

### An emergency stop

A variable puts the API and ingestion in maintenance: they answer 503 with a `Retry-After` of one hour. The tantive nodes retry their sends later, without losing anything within their two-day capture window.

## 9. What remains open

- **The legal texts.** The legal pages of the site were reviewed by my lawyer. They exist in French only.
- **Duplicates.** A batch sent again after a network error produces two objects. Deduplication by identifier is up to whoever reads the corpus.
- **Settings to revisit with traffic.** The cache duration and the number of prompts drawn per job are starting values.
- **The corpus.** It joins no public dataset without an explicit decision on my part.

The repository is under the Apache-2.0 license: it is made to be forked. The last article returns to the starting point of the dossier: what routing changes on a real deployment.
