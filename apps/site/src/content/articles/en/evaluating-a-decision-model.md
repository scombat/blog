---
title: "Evaluating a decision model: who judges the judge?"
description: "Evaluating a judgment rather than an answer: building a reproducible benchmark, consensus among judges, baselines, QWK and confidence intervals applied to S1D1."
date: 2026-12-17
tags: [model-routing, inference, llm, classification, benchmarks, open-source]
dossier: s1d1-decide-before-you-infer
episode: 3
translationOf: evaluer-un-modele-de-decision
sourceHash: 44eaf3b97152ba9f
seoTitle: Evaluating a decision model
draft: false
---

In the previous episode we kept one reservation: all its measurements compared S1D1 to Gemma 4, the judge that annotated its corpus. A good score only tells us that the student imitates its teacher. It does not say that the LLM-as-judge is right, nor that the distilled model learned the rubric rather than the habits of the one reading it.

I first looked for the answer elsewhere, on a published benchmark where other routers already report their numbers. S1D1 got disappointing results there. Then a baseline added as a precaution, the length of the prompt in characters, did as well as S1D1 and better than the reference router on two question sets out of three. So the measurement itself was what needed questioning. A benchmark published with a tool first measures what that tool can do, not necessarily the question asked by whoever compares against it.

Here we will go through the design of our benchmark: [s1d1-bench](https://github.com/scombat/s1d1-bench). We will then see the method I take from it to evaluate a decision model, a classifier or an LLM used as a judge. S1D1 also predicts the task and the tool need of a prompt: this article sticks to the evaluation of complexity.

## 1. Are we measuring the right thing?

To compare S1D1 to other routers, I needed a benchmark whose data is shipped, whose reference router runs without an API key and whose results are published as numbers. Only one met all the conditions: the evaluation of [RouteLLM](https://arxiv.org/abs/2406.18665).

I had shortlisted others at first but RouterBench can no longer be replayed: the published set no longer matches the paper's and the results of its routers exist only as figures. RouterArena accepts submissions, but each one requires paid calls to LLMs.

### What does RouteLLM measure?

RouteLLM pits two models, GPT-4 and Mixtral 8x7B, against each other on three question sets: MT-Bench, GSM8K and MMLU. A router gives each question a score and the questions with the highest scores go to GPT-4.

Take a hundred questions. If Mixtral gets 60 right and GPT-4 80, the gap to recover is 20 points. A router that sends half of the questions to GPT-4 and reaches 75 has recovered three quarters of that gap. The benchmark's metric, APGR (_average performance gap recovered_), averages this recovered share as the proportion of calls to GPT-4 varies. A router that draws at random gets 0.5.

### Reproduce before competing

Before running S1D1 through it, I replayed the BERT router that RouteLLM publishes. I recovered the paper's nine numbers to two decimal places. Without this step, a bad result for S1D1 could have come from my setup or from an error in the bench.

### How does S1D1 do?

| Router          | MT-Bench (72 questions) | GSM8K (1,307) | MMLU (14,037) |
| --------------- | ----------------------- | ------------- | ------------- |
| Random          | 0.507                   | 0.507         | 0.501         |
| Prompt length   | 0.556                   | 0.598         | 0.583         |
| RouteLLM's BERT | 0.751                   | 0.531         | 0.572         |
| S1D1            | 0.401                   | 0.539         | 0.593         |

The "Prompt length" row is a baseline that RouteLLM does not include: its score is the number of characters of the question. On GSM8K and MMLU this baseline beats RouteLLM's trained router and S1D1 does not really stand apart from it. Without it, 0.593 on MMLU would have looked like a success.

### Complexity or preference?

The only clear result in the table is RouteLLM's BERT on MT-Bench. This router is trained on comparisons between GPT-4 and Mixtral and that is exactly the question the benchmark asks: on this question, does GPT-4 do better than Mixtral?

On GSM8K and MMLU RouteLLM's router drops to 0.531 and 0.572, below the prompt length. Its training data looks more like the questions of MT-Bench than those of the other two sets: it does better on the exam that looks like what it studied for.

S1D1 answers another question: how much effort does the answer take? The two often diverge. On MT-Bench, GPT-4's advantage is concentrated on short but tricky math problems, which S1D1 scores low (0.24 on average). Conversely, it gives high scores to essays that take long to write (up to 0.63), which Mixtral handles as well as GPT-4.

This benchmark measures a preference between two models, in English. It does not measure the complexity of a prompt. I needed a benchmark built for that question.

## 2. Who decides the right answer?

The complexity of a prompt does not exist in nature: it is a convention, written in the rubric of the previous article. The only truth available is therefore the judgment of those who apply that rubric.

### One judge is not enough

Gemma 4 annotated the training corpus. If the benchmark's reference came from it alone, a good score would mean "S1D1 imitates Gemma 4", which we have already seen together. A judge also has its reading habits: it can lean systematically toward the tier above or below and nothing in its own labels lets you see it.

### So how do we build a consensus?

The reference comes from three open-weight judges, run locally: Gemma 4 31B, Qwen3.8 27B and gpt-oss-20b. All receive the same rubric word for word, at temperature 0, with a pinned revision and reasoning capped at 512 tokens. They see only the prompt: neither its source, nor its language, nor the target tier.

I left the models available through an API out of this base. They change without notice (a new version served under the same name, service optimization, response cache, etc.) and anyone who wants to must be able to replay a published number reliably.

### The median to the rescue!

Take a prompt that the three judges classify `low`, `medium` and `high`. The median keeps the middle vote, `medium`. If the third judge had answered `expert`, it would not have moved. A mean would have shifted upward and it also assumes that the gap between two neighboring tiers is the same everywhere, which our rubric does not say.

Each prompt of the benchmark exists in four languages. Our rubric states that a translated prompt receives the same labels as the original. A prompt therefore receives twelve votes, 3 judges x 4 languages, and its reference is the median of the twelve. With twelve votes the middle falls between two of them: the rule takes the mean of their ranks, rounded down. Two neighboring votes therefore give the lower of the two. A judge that returns no readable label abstains and its vote leaves the median. If more than half of the votes are missing, the prompt stays without a tier.

### What about the teacher's bias?

Gemma 4 remains one of the three judges, since it applies the rubric well. Three guardrails frame it:

- it is never alone;
- each result of S1D1 is given twice, against the median of the three judges and against that of the other two;
- its own agreement with the other two judges is published like that of any judge.

If S1D1 had learned Gemma 4's habits rather than the rubric, its score should drop as soon as Gemma 4 leaves the reference. Section 7 runs this test and states what it allows us to conclude.

## 3. Building an evaluation set

The `base-v1` set has 90 base prompts, 80 sampled and 10 written by hand, each in four languages, that is 360 prompts. Four choices shaped it.

### Prompts the model has never seen

As everyone knows, a prompt present in the training corpus skews the measurement. The prompts therefore come from three public sets under a permissive license: Dolly-15k for the bottom of the scale, OASST2 for the middle and Arena-Hard for the top. An exclusion list removes every prompt of S1D1's corpus. It is published as hashes, without the text of the prompts. Hashing only spots exact copies: a paraphrase or a translation of a prompt seen in training would pass this filter.

All these prompts were written by humans. A set generated by a model would measure the rubric on requests nobody made.

### Stratified sampling

A sample taken at random from this pool follows the real distribution: hard prompts are rare in it. Out of 90 prompts, too few would remain at the top of the scale to measure anything.

The sampling is therefore stratified. A local judge, Qwen3.8, first sorts a few hundred candidates. It is not Gemma 4, so that its biases do not compound those of the training. A random selection with a fixed seed then takes 20 prompts per tier, from `trivial` to `high`, with a quota of prompts that need tools.

I did not pick any prompt! The only manual step I took is a veto limited to two cases: two prompts from the same template and a prompt that translation would distort, such as a question of English grammar. I also recorded each removal with its reason.

### The rare cases, written by hand

The pool contains almost no `expert` prompt. I wrote ten by hand in mathematics, concurrent systems, clinical pharmacology, data law or cryptography. They are tagged by origin in the metadata and every result can also be read without them.

The pre-sort and my ten prompts serve to fill each tier with candidates, not to set the reference. The tier of a prompt is the one given by the median of the judges, computed afterward:

| Reference tier | Prompts (out of 360) |
| -------------- | -------------------- |
| `trivial`      | 68                   |
| `low`          | 116                  |
| `medium`       | 116                  |
| `high`         | 52                   |
| `expert`       | 8                    |

### Why four languages?

Each prompt is translated into French, Russian and Chinese. The four versions have the same content: a score gap between two languages then comes from the language or from what the translation shifted in the request, the subject staying the same.

The translation is done by Qwen3.8 with a fixed, published instruction. It is then checked:

- I read the 90 French translations in full;
- for Russian and Chinese, an automatic check verifies the structure, a judge verifies that the task stays the same and a second one that the request has neither gained nor lost anything;
- for the Arena-Hard prompts, the translations published by Google serve as a cross-check.

The model's output is never touched up. A human correction lives in a separate file, with its author and its reason.

## 4. When is a score good?

To read a score you need a suitable metric and two reference points: the floor given by a baseline that does not read the prompt and the ceiling given by the agreement of the judges among themselves.

### Why not count the right answers?

Take two classifiers that are each wrong once on a `low` prompt. The first answers `medium`, the second `expert`. The share of exact tiers gives them the same grade, whereas the second error would send a simple question to the most expensive model.

QWK (_quadratic weighted kappa_) addresses this flaw. It penalizes an error by the square of its distance: one tier apart costs 1, two cost 4, three cost 9. It also removes the agreement expected by chance, computed as if the classifier and the reference distributed their tiers independently of each other. It is 1 for perfect agreement and 0 for agreement due to chance. Agreement worse than chance makes it negative.

$$
\kappa = 1 - \frac{\sum_{i,j} w_{ij}\, O_{ij}}{\sum_{i,j} w_{ij}\, E_{ij}}, \qquad w_{ij} = \frac{(i-j)^2}{(k-1)^2}
$$

O counts the prompts classified at tier i by the reference and at tier j by the classifier. E is the same table as chance would fill it and k is 5, the number of tiers.

### The floor: three baselines

Three baselines, which are not models, run on the same prompts:

| Baseline | What it does                           | QWK             | Exact tiers    |
| -------- | -------------------------------------- | --------------- | -------------- |
| Random   | Draws a tier at random (ten tries)     | −0.028 to 0.049 | 13.9% to 23.3% |
| Constant | Answers `low` everywhere               | 0.000           | 32.2%          |
| Length   | Classifies by the number of characters | 0.543           | 39.4%          |

The constant shows why the share of exact tiers misleads: answering `low` to everything is right a third of the time, for a QWK of zero.

The length baseline sorts the prompts of each language into ten deciles by their number of characters. The first two deciles go to `trivial`, the next three to `low`, the next three to `medium`, the ninth to `high` and the tenth to `expert`. This is the floor I use. A classifier that does no better than 0.543 does not show, on this benchmark, greater fidelity to the rubric than the rule "a long prompt is harder".

### Where is the ceiling?

The judges do not agree with each other and their disagreement gives the measure of what can be expected from a classifier. Each judge is scored against the median of the other two:

![QWK of each judge against the median of the other two, with its confidence interval: Gemma 4 31B at 0.827, Qwen3.8 27B at 0.794, gpt-oss-20b at 0.702 and their mean at 0.774.](../fr/evaluer-un-modele-de-decision/plafond-juges.svg "Source: s1d1-bench, base-v1 report (tables/ceiling.csv). 95% CI over 1,000 resamplings of the 90 base prompts")

The ceiling is therefore 0.774. It is an experimental reference point: a classifier can exceed it by reproducing the consensus of the judges. Besides, the two numbers are not measured against the same reference: a judge is scored against the median of the other two, a classifier against the median of the three.

A score is read next to these two reference points, 0.543 and 0.774.

## 5. Measuring uncertainty

The 90 base prompts are a small sample. With ninety others, the same classifier would have gotten another score. So we have to say by how much it could vary.

### What is a score on 90 prompts worth?

The bootstrap answers without imposing a probability distribution on the score. We draw 90 prompts at random among the 90, with replacement: some come out twice, others not at all. We recompute the QWK on this sample and repeat this a thousand times. The interval that contains 95% of the thousand values is the confidence interval.

For S1D1, the result is written 0.807 [0.734, 0.852].

The resampling is done on the 90 base prompts and not on the 360 versions. The four translations of the same prompt are not independent: drawing them separately would suggest four times more data and give an interval that is too narrow.

### How do we compare two classifiers?

Some samples are harder than others and they are harder for both classifiers at once: their scores rise and fall together.

A paired comparison takes this into account: it sets the two classifiers against each other on the same prompts, pair by pair. On each of the thousand samples, we compute the QWK of both classifiers and keep their difference. The interval then bears on the gap itself. Between S1D1 and the length baseline, this gap is 0.264 [0.159, 0.383]: it does not contain zero.

### The two-sigma rule

One source of noise remains: the training itself. Two training runs that differ only in their seed give two slightly different models, hence two slightly different scores. I measured this variation over three seeds: the QWK moves by about 0.005 from one run to the next. This value is the standard deviation of the score, written σ (sigma). Three runs give only a rough estimate of it. A gap smaller than this noise between two classifiers can come from the chance of training alone.

The two-sigma rule sets the margin to take over this noise. It is a conservative criterion, specific to this protocol. I set it before processing the results. In my view we can then write "better than" only if two conditions are met:

1. the interval of the paired gap does not contain zero;
2. its bound closest to zero exceeds 2 σ, that is 0.010.

![QWK gap between S1D1 full and five candidates, with its confidence interval and the 2 σ threshold at 0.010. The length baseline and S1D1 tiny pass the rule. S1D1 compact, S1D1 small and the 4-billion-parameter LLM do not pass it.](../fr/evaluer-un-modele-de-decision/ecarts-apparies.svg "Source: s1d1-bench, base-v1 report (tables/paired.csv). Paired gap over 1,000 resamplings of the 90 base prompts, σ = 0.005")

The S1D1 compact row shows the point of the second condition. The interval excludes zero, but its lower bound, 0.009, stays under 0.010. Another training run of the same variant could erase the gap.

## 6. The results

On 360 prompts, that is 90 base prompts in four languages, S1D1 full agrees with the median of the three judges at a QWK of 0.807 [0.734, 0.852]. The ceiling between judges is 0.774 and the length baseline 0.543. The two S1D1 variants in the table, full and small, are quantized to int8.

| Classifier                            | QWK [95% CI]          | Exact tiers |
| ------------------------------------- | --------------------- | ----------- |
| S1D1 full                             | 0.807 [0.734, 0.852]  | 65.6%       |
| 4-billion-parameter LLM (Gemma 4 E4B) | 0.789 [0.698, 0.853]  | 54.5%       |
| _Ceiling: mean of the three judges_   | 0.774 [0.718, 0.815]  | 60.0%       |
| S1D1 small                            | 0.772 [0.700, 0.822]  | 65.0%       |
| _Floor: prompt length_                | 0.543 [0.424, 0.647]  | 39.4%       |
| Laya english                          | 0.405 [0.314, 0.490]  | 31.1%       |
| NVIDIA (90 English prompts)           | 0.311 [0.209, 0.415]  | 26.7%       |
| RouteLLM's BERT                       | 0.278 [0.132, 0.408]  | 38.1%       |
| Laya multilingual                     | 0.119 [−0.040, 0.264] | 27.8%       |
| LiteLLM's heuristic                   | 0.089 [0.026, 0.172]  | 34.2%       |

![QWK of four classifiers with their confidence interval: S1D1 full at 0.807, the 4-billion-parameter LLM at 0.789, S1D1 small at 0.772 and Laya english at 0.405. Two lines mark the ceiling at 0.774 and the floor at 0.543.](../fr/evaluer-un-modele-de-decision/resultats.svg "Source: s1d1-bench, base-v1 report. 360 prompts, 95% CI over 1,000 resamplings of the 90 base prompts")

### S1D1 at the level of the judges

The interval of S1D1 contains the ceiling. S1D1 therefore stands at the level of agreement of the judges. On the other hand, it does stand apart from the length baseline and the gap passes the two-sigma rule.

The small variant, more than five times lighter, cannot be told apart from the full variant. It is the one I deploy most often and the benchmark gives no reason to change.

### The other classifiers

None was trained or tuned for this rubric. Each is read as it is published and this reading has its limits:

- **Laya** and **LiteLLM's heuristic** are the two classifiers that LiteLLM offers for its automatic routing. Their four levels are mapped name by name onto the rubric's tiers.
- **RouteLLM's BERT** predicts the probability that GPT-4 beats Mixtral, not a tier. Its score is cut into five equal bands.
- **NVIDIA's classifier** reads only English. It is measured on the 90 English prompts, where S1D1 gets 0.840.

These classifiers stay below the length baseline, as point estimates. The paired gap with S1D1 passes the two-sigma rule for each one. This result says that they do not measure complexity as the rubric defines it. It does not say that they route badly: RouteLLM, for example, answers another question, as section 1 showed.

### Does a small LLM do as well?

The closest candidate is a 4-billion-parameter LLM that is given the rubric, like a judge, without reasoning. Its QWK, computed on 356 prompts after four abstentions, is 0.789 and the gap with S1D1, 0.016 [−0.068, 0.103], does not pass the rule: the benchmark does not separate them. That does not prove they are equivalent: with 90 base prompts, a gap of this size is below what the measurement can resolve.

What separates them is the cost of the decision. Both are measured on the same Mac M4 Max, one prompt at a time, in median time. This LLM answers in 1.1 seconds per prompt on GPU and weighs 8.9 GB. S1D1 answers, according to our tests, in 9.1 milliseconds on CPU and weighs 310 MB. 🎉

## 7. What averages hide

A global QWK sums up 360 prompts in one number. Four breakdowns show what it smooths over.

### Does the model hold up in the four languages?

| Language | QWK of S1D1 |
| -------- | ----------- |
| English  | 0.840       |
| French   | 0.802       |
| Russian  | 0.793       |
| Chinese  | 0.787       |

These are point estimates: the intervals of the four languages overlap. S1D1 loses little outside English whereas LiteLLM's heuristic goes from 0.205 in English to a score between 0.044 and 0.061 elsewhere: its keyword lists are English.

The paired set allows a finer measurement. For 34% of the base prompts, S1D1 changes tier between two languages, by one notch on average. The Gemma 4 judge itself changes for 25%. A translation therefore also shifts the judgment of an LLM and S1D1 is a little more sensitive to it.

### The distribution of predictions

LiteLLM's heuristic answers `low` on 93% of the prompts. Its share of exact tiers, 34.2%, is read next to that of the baseline that answers `low` everywhere, 32.2%. Looking at the distribution of predictions avoids mistaking a constant for a classifier.

### The errors, tier by tier

![Mean signed error of S1D1 full by reference tier: +0.49 tier on trivial, +0.09 on low, −0.25 on medium, −0.38 on high and −1.00 on expert.](../fr/evaluer-un-modele-de-decision/erreurs-par-palier.svg "Source: s1d1-bench, base-v1 report (tables/by_tier.csv). S1D1 full, 360 prompts")

S1D1 tightens the scale toward its middle: it overestimates trivial prompts and underestimates the hardest ones. It never predicts `expert`, as I told you back in the previous article. On the eight prompts the judges place there, that is two base prompts in their four languages, it answers `high`, one notch below. For routing this is the least costly error: the prompt still goes to a model at the top of the range.

With eight prompts, the `expert` tier remains the least measured part of the benchmark. I hope to gather real `expert` prompts in the near future, drawn from usage rather than written by hand, to improve the model and revise our benchmark.

### Did S1D1 learn the rubric or its judge?

When Gemma 4 leaves the reference, the score of S1D1 drops little:

| Classifier                            | With Gemma 4         | Without Gemma 4      |
| ------------------------------------- | -------------------- | -------------------- |
| S1D1 full                             | 0.807 [0.734, 0.852] | 0.785 [0.713, 0.834] |
| S1D1 small                            | 0.772 [0.700, 0.822] | 0.736 [0.664, 0.789] |
| 4-billion-parameter LLM (Gemma 4 E4B) | 0.789 [0.698, 0.853] | 0.713 [0.628, 0.774] |

S1D1 full loses 0.022 in QWK against two judges that never annotated its corpus. The small LLM of the Gemma family loses 0.076. Removing Gemma 4 also changes the reference: 20 of the 90 base prompts change tier, 18 of them downward. The `high` tier goes from 52 to 28 prompts and `expert` from 8 to 0. This new distribution can favor S1D1, which underestimates the hardest prompts and never predicts `expert`. The drop of 0.022 therefore measures the sensitivity of the score to a change of reference, not directly the bias inherited from the teacher. The intervals overlap and I draw no ranking from them. My reading is more modest: the score of S1D1 still holds when its teacher leaves the room, though this test alone is not enough to rule out an inherited bias.

## 8. A benchmark anyone can replay

A number nobody can redo remains a claim. [s1d1-bench](https://github.com/scombat/s1d1-bench) therefore publishes the prompts, the votes of the judges, the predictions of each classifier, the results and the code that produces the report. The code is under the Apache-2.0 license, the data under CC-BY-4.0 or the license of its source. On every pull request, the repository's CI replays the tests and validates each judge and classifier folder submitted.

### How is it built?

Everything rests on files. A judge is a folder: its labels and a header that says which model judged, at which revision, with which instruction. A classifier is a folder in the same format. Each step is a command:

1. `bench pool` and `bench draw` build the pool and draw the prompts by stratum.
2. `bench translate` and `bench check` translate and check the translations.
3. `bench judge` has the prompts judged by a local model.
4. `bench classify` runs a classifier or a baseline.
5. `bench run` gathers judges and classifiers in a single table, one row per prompt.
6. `bench report` writes the report, its tables and its figures.

### What makes it replayable?

The judges are open-weight models, at temperature 0 and at a pinned revision: their answers are stable, with no guarantee of an identical text from one machine to another. The report, for its part, is regenerated byte for byte from the published files. The selection of the prompts has a fixed seed. A published judge file is never modified. A correction is a new file with its author and the original stays.

### Adding a judge or a classifier

One more judge or classifier is one more folder, hence one more column in the table. Nothing is rerun for the others. A classifier plugs in through an adapter: eight exist, including those of S1D1, Laya, LiteLLM, RouteLLM and NVIDIA.

A judge can also be a model behind an API or a person, in the same format. Its folder is then marked as not replayable and it stays out of the main number.

## 9. What we still have not measured

This benchmark measures one thing: the fidelity of a classifier to the rubric, as three judges apply it. It leaves four questions open.

- **The rubric itself.** Is a prompt classified `low` really well served by a small model? All our judges, those of this article like those of the previous one, score the prompt. To know, we would need a benchmark that judges the answers of the models.
- **The gains of routing.** Going from a score to a model is specific to each deployment, with its catalog, its prices and its usage. The savings achieved and the quality preserved can only be read there. In a first measurement, limited to my own usage and still preliminary, 76% of the requests were routed to models cheaper than the most capable one. The spend is up to 66% lower than the estimate for the same traffic sent entirely to the latter (at the rate observed on that model). The quality of the answers is not measured there.
- **The real distribution.** The set is built by strata and made of isolated prompts, without the history of the session they come from. This context will stay out of the benchmark: S1D1 classifies a single message.
- **The other languages.** Four languages are covered here, out of the 138 that S1D1 reads.

The method, for its part, carries over to any model that imitates a judgment: check what the existing benchmark measures, build the reference on several judges, set a floor and a ceiling, give an interval to each number and fix in advance the rule that allows you to write "better than".

To measure what routing brings, you need a deployment. The next episode presents the server that makes it possible: tantive.
