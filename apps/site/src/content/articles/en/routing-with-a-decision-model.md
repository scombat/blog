---
title: "Routing with a decision model: from prediction to policy"
description: "Routing requests between LLMs from a complexity score: what the gateway does with a decision, recalibrating the tier bounds, a first capability measurement and a spend readout, with S1D1 in LiteLLM."
date: 2026-12-18
tags: [model-routing, inference, llm, classification, open-source]
dossier: s1d1-decide-before-you-infer
episode: 6
translationOf: router-avec-un-modele-de-decision
sourceHash: 91d3f2b36f8629a5
seoTitle: Routing with a decision model
draft: false
---

S1D1 routes my own requests between several LLMs through LiteLLM: I call a single model name and the router chooses which one to use. In this last article of the dossier, we will see what I had to tune to get there and what I still have to measure.

Between a complexity score and the choice of a model, I had to look at what the gateway did with each decision and recalibrate the bounds that cut the score into tiers. I then measured what models of different sizes get right depending on the complexity of the request, and took a readout of one week of my spend. The recalibration raises the agreement with LiteLLM's test cases from 27 to 44 out of 80 without retraining the model. The first capability measurement confirms that success drops as the tier rises. It is still too narrow to write a policy from.

This article is for people who run an LLM gateway and want to know what complexity-based routing changes before turning it on for everyone.

## 1. The path of a request

The reference deployment of this dossier places three components between the user and the model:

```mermaid
flowchart LR
  accTitle: Path of a routed request
  U[Request] --> S[S1D1: characterize]
  S --> P[Policy: decide]
  P --> G[Gateway: execute]
  G --> M[Selected model]
```

S1D1 predicts the complexity of a request, along with its task and its need for tools. The LiteLLM integration studied here mostly uses the complexity.

Let's follow the prompt from the incident in article 4. S1D1 gives it a complexity of 0.516. This score is the prediction, the only operation that belongs to the model. The next two belong to the deployment: its bounds place 0.516 in the `COMPLEX` tier (the discretization), then its table maps this tier to a model with its reasoning effort (the allocation). Each one can be changed without touching the others.

The allocation fits in a few lines of configuration:

```yaml
tiers: { SIMPLE: cheap, MEDIUM: medium, COMPLEX: strong, REASONING: reasoning }
```

The user calls a single model name, the router's. The gateway classifies the message, then forwards the request to the model the table names. Two tiers can share the same model with a different reasoning effort: the catalog then declares one entry per pair.

`REASONING` is a tier name defined by LiteLLM. For S1D1, it corresponds to the highest slice of the complexity score: we saw in article 2 why the reasoning prediction was dropped.

This table claims that the `medium` model can answer `MEDIUM` requests, and nothing guarantees it. Sections 4 and 5 describe how I try to verify it.

### Why the policy stays outside the model

As we saw in article 2, my first rubric defined a tier by the model able to answer. Every change to the catalog would have required annotating the corpus again and then retraining. I kept this lesson for routing: when a provider releases a cheaper model or changes its prices, I want to revise my table without touching the weights of S1D1.

### Complexity is not the only constraint

A trivial request can require a capable model for reasons unrelated to its complexity:

- a very long context window;
- an image or a document to read;
- the use of tools;
- a structured output;
- a confidentiality or hosting constraint.

These constraints form an eligibility filter, applied before any cost calculation. A model unable to handle the request is not a candidate, whatever its price.

## 2. What the gateway does with a decision

I started by reading LiteLLM's spend logs during a session of the OpenCode coding agent. I wanted to know what the classifier received and how often it was called, then what the gateway decided when it did not answer. A routed request leaves an entry in these logs with the selected tier and the reason for it. When the classifier is called, its call has its own entry.

These observations date from October 22, 2026, on LiteLLM 1.107 with an `llm`-type classifier. The gateway was set to `classification_mode: user_turn`. Behaviors and default values have changed from one version to the next.

### What does the classifier receive?

A request of 1,366 tokens, 1,362 of them system prompt, produced a 36-token call to the classifier: it receives only the user's last turn. The two counts come from two log entries, each counted for its own call. I did not reconcile them token by token. In this deployment, the session context stayed out of the score. This is consistent with the training of S1D1, which reads a single message. I did not verify it on other LiteLLM configurations.

### When LiteLLM reuses a classification

Seven requests from the same session produced a single call to the classifier. The six that followed carried the decision of the first, flagged `conversation_continuing` in the log.

LiteLLM distinguishes three mechanisms that can produce this result:

| Mechanism                        | Behavior                                                                       |
| -------------------------------- | ------------------------------------------------------------------------------ |
| Classification on every request  | One classifier call per request                                                |
| `classification_mode: user_turn` | One call per new user message, reused on continuations                         |
| `session_affinity`               | The selected model is kept for the session, if the client sends a `session_id` |

This flag marks continuations. With the `user_turn` setting of this deployment, a single call means the gateway saw a single user message in those seven requests. The six others were tool results. This readout does not show a session that would keep the tier of its first message.

The risk depends on the mechanism. With `user_turn`, a new user message is classified again. With session affinity, a conversation opened with "hello" keeps a small model when the hard question arrives.

Coding agents complicate this picture. Some inject housekeeping text with the `user` role, which the gateway mistakes for new user messages. The release notes of LiteLLM 1.111.0, dated November 25, 2026, fix several behaviors of this kind.

### What if the classifier does not answer?

When tantive does not answer in time, the gateway applies its fallback: the default model or its keyword heuristic. In the incident from article 4, a 2,295-token prompt was classified `COMPLEX` by this heuristic. The same tantive image run locally gave it `MEDIUM`, with a score of 0.516.

The routing log says who decided. It is the first thing I look at when a routing decision surprises me.

### The cooldown after a failure

Depending on its settings, the gateway sets a classifier aside after a failure. In the deployment observed, a single failure set it aside for five minutes. During that time, every request goes through the fallback. If routing seems stuck on one model, this may be why.

## 3. Setting the tier bounds

S1D1 returns a score between 0.01 and 1. The bounds that cut this score into tiers belong to the deployment. Changing them is a matter of policy: no retraining is needed.

### One prediction, two tiers

The incident prompt scores 0.516. Its place depends on the boundaries:

| Set of bounds       | `SIMPLE` / `MEDIUM` boundary | `MEDIUM` / `COMPLEX` boundary | `COMPLEX` / `REASONING` boundary | Tier of 0.516 |
| ------------------- | ---------------------------- | ----------------------------- | -------------------------------- | ------------- |
| Original            | 0.50                         | 0.60                          | 0.90                             | `MEDIUM`      |
| After recalibration | 0.30                         | 0.40                          | 0.75                             | `COMPLEX`     |

![Two score axes from 0 to 1 cut into four tiers. With the original bounds, the score 0.516 falls in MEDIUM. After recalibration, it falls in COMPLEX.](../fr/router-avec-un-modele-de-decision/bornes-paliers.svg "Original bounds 0.50 / 0.60 / 0.90, bounds after recalibration 0.30 / 0.40 / 0.75")

### The original bounds sent requests too low

For the first integration in LiteLLM, the bounds came from a mapping table written by hand, the one that tantive's documentation gave as an example. I had not measured them. When I checked them against the 80 test cases that LiteLLM publishes for its own router, I found the expected tier only 27 times. The 53 errors all went the same way, toward a cheaper tier.

S1D1's scores cluster toward the middle of the scale, as article 3 showed. The cases LiteLLM expects in `MEDIUM` get a median score of 0.30: under a first bound at 0.50, they all went to `SIMPLE`. The flaw came from my reading of the score. The bounds had to be revised before considering any change to the model.

### The recalibration

To recalibrate, I went through four steps:

1. Three local judges answer LiteLLM's tier question, with the instruction and the criteria the gateway sends by default.
2. They annotate 90 prompts. The reference of each prompt is the median of the three votes.
3. Each prompt exists in four languages, which gives 360 S1D1 scores to cut.
4. The bounds are searched on a 0.01 grid according to three criteria, among them exact agreement and QWK.

The bounds I kept are a rounded value between the exact-agreement optimum and the QWK optimum.

### The result on the 80 cases

| Bounds              | Expected tier | Tier too low | Tier too high | QWK   |
| ------------------- | ------------- | ------------ | ------------- | ----- |
| Original            | 27            | 53           | 0             | 0.288 |
| After recalibration | 44            | 32           | 4             | 0.608 |

Agreement goes from 33.75% to 55%, a gain of 21.25 points without retraining. Errors toward a lower tier fall from 53 to 32. They remain eight times more numerous than errors toward a higher tier: under-allocation remains the main risk of this policy.

This result has four limits, which I prefer to give along with it:

- **The 80 cases describe an expected behavior.** They say which tier LiteLLM expects. They do not prove that the model placed behind this tier answers correctly.
- **The 90 prompts have become a calibration set.** They were used to choose the bounds: they can no longer show how well the bounds perform.
- **The 80 cases were used once before the test.** They verified that the judges understood LiteLLM's question. The bounds themselves never saw them.
- **One of the three judges labeled the training data of S1D1.** Its agreement with the model is partly a given.

This correction shows up on the bill. On the calibration set, the share of `SIMPLE` goes from 75% to 44%: by reducing errors toward a lower tier, I accept sending more requests to the expensive tiers.

### The top tier

`REASONING` is still rarely returned. On the calibration set, the median score of `REASONING` prompts is 0.46, below that of `COMPLEX` prompts at 0.60. With medians in that order, I found no bound that isolates this tier. The benchmark already said so for `expert`.

When a poorly served hard question is costly, two settings exist:

- placing the most capable model behind the last two tiers;
- lowering the last bounds, which sends more requests upward.

In both cases, the distribution of decisions by tier can be read in tantive's metrics before and after the change.

## 4. Measuring the catalog's capabilities

So far, the whole dossier has asked whether S1D1 characterizes a request correctly. While recalibrating my bounds, I ran into a question that the benchmark of article 3 left open: can the model my table places behind a tier answer the requests of that tier?

The answer lies in the models' own answers. I ran a first measurement on December 18, 2026, on a reduced catalog. This section first says what I am looking for, then what I obtained.

### One curve per model

What I am looking for is a capability curve: for each model of the catalog, the share of acceptable answers as a function of the complexity of the request. A small model holds on simple requests and then falls off: the place where it falls off is what my policy needs to know.

This relation depends on the catalog and changes with it, which made me keep it outside S1D1.

### The task matters as much as the complexity

A model's capabilities are not uniform from one task to another. A small model specialized in code can beat a more expensive general-purpose model on a programming request and stay far behind it in translation.

Capability is described by a function of the model $m$, the complexity $c$ and the task $t$:

$$
Q(m, c, t) = P(\text{acceptable answer} \mid m, c, t)
$$

S1D1 already predicts the two inputs that do not depend on the catalog: the complexity and the task.

### The protocol

The full protocol starts from a corpus of prompts representative of the tasks of the deployment, annotated by tier. Every model of the catalog answers the same prompts. An answer is verified by a deterministic test when one exists, by several judges otherwise. Quality is recorded along with tokens, cost, latency, failures and retries.

The models and the bounds are chosen on a first set. The complete policy is then measured on an independent set, with confidence intervals and paired comparisons.

### Two distinct experiments

The first one uses the reference complexity labels. It asks whether the complexity rubric tracks the capabilities required.

The second one uses the predictions of S1D1. It measures what its errors cost in quality and in spend.

A policy built on perfect annotations can give good results and then degrade with the imperfect predictions of the classifier. The gap between the two experiments is the part of the result that comes down to S1D1.

### A first measurement

For this first measurement, I started from four sizes of Gemma 4 that I could serve locally with MLX, at 8-bit, with thinking disabled. Staying within a single family was meant to make size the main difference between candidates. The 12B is the exception: its architecture and its runtime differ from those of the other three.

The four candidates answer the 90 English prompts of the benchmark of article 3, already annotated by tier. Two judges from other families, Qwen3.8 27B and gpt-oss-20b, read each answer: it is acceptable if both accept it. On 11 closed-answer prompts, a deterministic key decides in their place. The shares are given with 95% Wilson intervals and the gaps between neighboring sizes by paired bootstrap.

The acceptance rubric and the keys were written before the full run. Gemma 4 31B is a judge in the benchmark of article 3. It is kept out of the jury here: it would grade its own family.

First experiment, share of acceptable answers by reference tier:

| Tier (prompts) | e2b | e4b | 12B | 31B  |
| -------------- | --- | --- | --- | ---- |
| `trivial` (17) | 88% | 88% | 94% | 100% |
| `low` (29)     | 55% | 55% | 55% | 79%  |
| `medium` (29)  | 45% | 62% | 62% | 66%  |
| `high` (13)    | 8%  | 8%  | 23% | 31%  |

The `expert` tier has only 2 English prompts. No candidate gets an acceptable answer there and it is not interpreted.

Second experiment, by tier predicted by S1D1 (full variant):

| Tier (prompts) | e2b | e4b | 12B | 31B  |
| -------------- | --- | --- | --- | ---- |
| `trivial` (13) | 77% | 85% | 92% | 100% |
| `low` (40)     | 73% | 70% | 65% | 83%  |
| `medium` (21)  | 19% | 43% | 62% | 62%  |
| `high` (16)    | 13% | 13% | 13% | 25%  |

![Two charts side by side for four sizes of Gemma 4. On the left, by reference tier, the share of acceptable answers drops from trivial to high: from 88% to 8% for the e2b, from 100% to 31% for the 31B. On the right, by tier predicted by S1D1, the same drop appears: from 77% to 13% for the e2b, from 100% to 25% for the 31B.](../fr/router-avec-un-modele-de-decision/courbes-capacite.svg "Gemma 4 on MLX at 8-bit, jury of two models, vertical bars: 95% Wilson intervals")

![Four charts, one per size of Gemma 4. Each plots the share of acceptable answers by tier, by reference tier then by tier predicted by S1D1. The two curves almost coincide for the 31B. For the e2b, they diverge on low (55% against 73%) and on medium (45% against 19%).](../fr/router-avec-un-modele-de-decision/reference-et-prediction.svg "Reference tier as a dashed line, tier predicted by S1D1 as a solid line")

### What do these results say?

The first result that interests me is the drop in the share of acceptable answers as the tier rises. It appears for all four candidates, with the reference annotations and S1D1's predictions alike. The complexity rubric of this dossier does carry information about the capability required.

On the requests S1D1 classifies as `medium`, Gemma 4 e2b gets only 19% of answers accepted by the jury, against 62% for the 12B and the 31B. It is the tier where the gap between sizes is the widest.

The second figure overlays the two readings for each candidate. The curves track each other closely for the 31B and diverge more for the e2b.

Over the 90 prompts as a whole, only the step from 12B to 31B rises above the noise: a gap of 11 points, with an interval of 4 to 19 points. The most troublesome result for a policy is that of the `high` tier, where every candidate stays below one acceptable answer in three. With this catalog alone, moving up one size at each tier would not be enough.

### Can a policy be drawn from it?

Not yet. I have set no quality threshold and 90 prompts do not separate two neighboring sizes on a tier.

Sample sizes are the first limit: 13 prompts in `high`, 29 at most per tier. At this scale, only two of the gaps between neighboring sizes have an interval that excludes zero.

The jury is the second. The two judges disagree on 14 to 20 answers per candidate, to the point that counting a disagreement as acceptable raises the shares by 10 to 35 points. They are smaller than the 31B candidate and four times accepted a value the key rejected: their verdict is least reliable where the task is hardest.

Gemma 4 also labeled the training data of S1D1 and is among the judges of the reference tier. Neither reading is independent of this family. Finally, the measurement is limited to a single turn, in English, without tools: agentic requests are not covered.

A local Gemma ladder shows the shape of the curves and the method. The catalog of a deployment remains to be measured the same way, with its own prompts.

## 5. Building a routing policy

With these curves, the policy becomes a calculation. Among the eligible models, it picks the cheapest one that meets the quality requirement:

$$
m^*(c, t) = \underset{m \in \mathcal{M}_{\text{eligible}}}{\operatorname{argmin}}\; C(m, c, t)
\quad \text{subject to} \quad Q(m, c, t) \geq Q_{\min}
$$

$C$ is the cost of an answer and $Q_{\min}$ the quality threshold chosen by the deployment. The set of eligible models comes from the section 1 filter.

The figures of section 4 give an example, to be read for its mechanics. On the predicted `medium` tier, the 12B and the 31B both get 62% of acceptable answers. Their median response time on my machine, all tiers combined, is 23 s for the first and 50 s for the second. With a threshold at 60%, the calculation would pick the 12B. With a threshold at 80%, none of the four candidates would pass: this tier would have to be served by a model outside this catalog.

I thus treat routing as a resource allocation under constraints, of which classification is the first step.

The table of section 1 is the special case of this calculation where the task is ignored and the four models are set by hand. I have not implemented a two-dimensional policy in LiteLLM. This formulation generalizes the architecture. It remains to be implemented.

The first measurement of section 4 does not allow this calculation yet. Its intervals are too wide to separate two neighboring models on a tier and its catalog is not that of a deployment.

A good policy is built on its own tests. Each deployment benefits from measuring its catalog on its own prompts, then opening the router to its teams and asking for their feedback. An answer judged insufficient is a signal to investigate: the model may be too small for the tier, but the prompt, the context or the specialization of the model may also be the cause. Section 6 describes this staged deployment.

The rest belongs to the deployment. The threshold $Q_{\min}$ expresses the level of quality the business requires. The catalog and the eligibility set what can be called: the available models with their prices and the technical or confidentiality constraints.

## 6. Deploying without taking unnecessary risk

I carried out this approach on two instances. On the development LiteLLM instance, our heaviest users volunteered as beta testers.

Their feedback changed almost every setting. The classification strategy moved to `user_turn`. The tier bounds moved, as did the models placed behind them. Latency made us separate the workers and move the container to 2 vCPUs. Some harnesses sent the same request several times: a cache now keeps it from being classified again. The small variant was enough in 99% of cases, so we dropped the full variant.

All the users of this trial found the routing useful. We went to production by enlarging the instance that serves S1D1. There, the router is one model among others in the catalog, opened to teams gradually: anyone can still call a model directly when the router's choice does not fit their need.

One step can come before this trial: shadow routing. The decision is computed on real traffic without being applied. It gives the deployment's own tier distribution, which no public corpus provides, with an estimate of what the policy would have changed. The policy is then recomputed when the catalog or the usage changes.

The fallback is chosen before the incident. Article 4 showed what happens when the classifier is shed: the gateway decides alone. A fallback to the most capable model protects quality and costs more. A fallback to the default model does the opposite.

## 7. What routing actually changes

### An estimate before turning it on

Before measuring anything, I had put an upper-bound calculation in the model card:

$$
\text{maximum savings} = p_{\text{routable}} \times \left(1 - \frac{C_{\text{small}}}{C_{\text{large}}}\right)
$$

The routable share is that of the requests a small model can claim to serve. In the naturally sampled part of the training corpus, 69% of prompts are `trivial` or `low`. With a small model at a marginal cost close to zero, the savings are bounded by this share: about 69% of the spend if every request cost the same price.

The bound rises when the large model reasons at length on easy requests: they then cost as much as the hard ones.

This bound is a ceiling. It assumes that the small model answers these requests well, which is not measured. It ignores the requests the router misplaces and the real traffic of the deployment, which does not have the composition of a public corpus. A distribution of requests is not a distribution of tokens either. The calculation serves to decide whether the trial is worth it.

### A first readout

S1D1 routes my requests through the gateway. I took one week of LiteLLM logs from December 2026 to see how the router had distributed them and what that represented in spend.

That week covered a bit of everything I do: agentic tasks, code reviewed with my limier tool, PR and commit message writing. Add to that documentation and web searches, and architecture and cybersecurity thinking.

Over this period, 76% of requests went to models cheaper than the most capable one. The spend is up to 66% lower than the estimate for the same traffic sent entirely to the latter.

| Indicator                                                  | Value                                               |
| ---------------------------------------------------------- | --------------------------------------------------- |
| Scope                                                      | One person, one week of December 2026               |
| Routed requests                                            | 232                                                 |
| Tokens                                                     | 17.37 million                                       |
| Catalog                                                    | Three models, from the cheapest to the most capable |
| Requests served by the cheapest model                      | 58%                                                 |
| Requests served by the intermediate model                  | 18%                                                 |
| Requests served by the most capable model                  | 24%                                                 |
| Tokens served by a model cheaper than the most capable one | 80%                                                 |
| Share of the most capable model in the spend               | 60%, for 20% of the tokens                          |
| Spend gap with the reference scenario                      | Between 40% and 66%                                 |
| Quality of the answers                                     | Not measured; no insufficient answer noted in use   |
| Retries and fallbacks                                      | Not counted                                         |

![Three stacked bars. The cheaper models serve 76% of requests and 80% of tokens for 40% of the spend. The most capable model serves 24% of requests and 20% of tokens for 60% of the spend.](../fr/router-avec-un-modele-de-decision/repartition-consommation.svg "Readout of one person over one week, shares read in the gateway's logs")

The range comes from two reference scenarios. The first applies the most capable model's average observed rate to all tokens. Its 20% of tokens account for 60% of the spend: at the same rate, the whole would cost three times the observed spend, a gap of 66%.

The second assumes that the most capable model costs three times the cheapest for the same number of tokens. It keeps its spend as it is and bills the other tokens at this rate: the gap falls to 40%. The difference between the two scenarios comes from the composition of the traffic. The small model's traffic probably contains more tokens read from cache, billed at a fraction of the price.

The tier of each request is deduced from the model served. A fallback or an escalation by context size may have moved a few requests.

The reference scenario is counterfactual. Sent entirely to the most capable model, this traffic could have produced a different token count, a different cache rate or fewer retries. The 66% gap compares a spend to an estimate: the quality of the two scenarios was not compared.

These requests are mine. Over the week, I noted no insufficient answer and no request I had to rephrase. This is one user's observation, with no evaluation rubric and no comparison with the most capable model.

### What is measured and what is not

| Claim                                                                     | Status                  |
| ------------------------------------------------------------------------- | ----------------------- |
| Recalibrating the bounds improves agreement on 80 cases                   | Measured                |
| The gateway reuses a decision on continuations                            | Observed on one session |
| Routing moves 76% of requests                                             | Preliminary readout     |
| The success of a ladder of local models drops as the predicted tier rises | Measured on 90 prompts  |
| The models of the deployed catalog are sufficient for their tier          | Not measured            |
| Quality is preserved after routing                                        | Not measured            |

I have not measured latency yet. The classifier adds a few milliseconds and the response time then depends on the selected model, its provider and its infrastructure.

Prompts whose difficulty lies in the pasted text remain a weak point. On the incident prompt, a report review, S1D1 judged it an ordinary analysis where the task required more.

## Decide before you infer

When I started working on S1D1, I was above all trying to make better use of LLMs. Why call a very capable model every time for requests that use only a small part of its capabilities?

Digging into this question, I found myself facing a far more interesting problem: how to characterize a request without answering it?

I spent much more time defining what the model had to learn than training it: the judge's rubric went through eight versions. I dropped the prediction of reasoning and revised my evaluation criteria. An incident in production, then bounds to recalibrate, showed me problems I had not anticipated. Complexity-based routing, which looks simple on paper, raises questions that belong as much to machine learning as to software architecture.

S1D1 is in production and routes my daily requests. The first spend readout is encouraging. I still have to measure the quality of the answers after routing and the capabilities of the models in my catalog.

What comes next is what interests me most. Until now, I have mainly used the complexity prediction. S1D1 also characterizes the task of a request and its need for tools. Why stop at choosing a more or less capable general-purpose LLM, when a request can be directed to a specialized model, an agent, a deterministic workflow or a program without an LLM?

This is the direction I would like to pursue. I do not yet know how far a small discriminative model can support the decisions of an agentic system, especially when they depend on a state that changes during execution. S1D1 reads a single message: my next experiments will have to address this question.

The token savings that motivated part of this project may be only the first benefit of this architecture. What interests me now is adapting the way a system handles a request to the nature of that request.
