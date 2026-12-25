---
title: "Building a decision model: from judgment to learning"
description: "How S1D1 was built: a judgment rubric, an LLM judge, a corpus of 115,000 annotated prompts and an encoder trained in three hours."
date: 2026-12-17
tags:
  [
    model-routing,
    inference,
    llm,
    classification,
    cost-optimization,
    open-source,
  ]
dossier: s1d1-decide-before-you-infer
episode: 2
translationOf: fabriquer-un-modele-de-decision
sourceHash: 06d410eb0f95fc79
updated: 2026-12-17
changes:
  [
    {
      date: 2026-12-17,
      note: Gradient descent figure replaced by a three-dimensional view.,
    },
  ]
seoTitle: Building a decision model
draft: false
---

The first episode of this dossier argued for an architecture: let a small model characterize each prompt before inference. In this one, we will see how that model, S1D1, was built.

Training the encoder took three hours on my Mac. Most of the work lies elsewhere: beyond the idea, deciding what the model must learn, writing it down in a rubric, choosing and framing an LLM-as-judge so that it annotates according to my intent. Above all I had to look for accessible, good-quality datasets, check that they are reliable, useful and practical, then build the corpus. What remained was to look at what had really been learned. I found no free, public dataset that annotates the complexity of a prompt the way I wanted to predict it. A subjective judgment, with no observable ground truth, had to become a supervised learning problem.

Each section presents a choice, its alternative and what settled it. The method is not limited to LLM routing: it serves to build any decision model, to choose a workflow, an agent or a RAG strategy.

## 1. Framing the problem

Before looking for data, one has to write down what the model must return. For S1D1, that is three predictions about a prompt: its complexity, its task and its need for tools. Five constraints frame this choice.

- **No corpus matched the goal.** None of the six public datasets I selected carries a complexity score. Only Magpie provides difficulty and category hints, themselves produced by an LLM. I would have preferred to start from real prompts. I have set up AI platforms for several clients and I offered each of them a side model that would have observed its employees' prompts to train a classifier of its own. All declined despite explicit consent and data that was anonymized then redacted. So the corpus starts from public data.
- **Complexity is a judgment.** Without a shared rubric, two competent readers place the same prompt on different tiers. The rubric writes this judgment down so that another reader can apply it and discuss it.
- **A single forward pass.** The three predictions come out together so that the decision costs a few milliseconds.
- **Independence from the catalog.** The model describes the request without looking at which LLM could answer it.
- **Every language.** Real prompts do not only arrive in English.

Each prediction then has its type. The task is a 19-class classification and the need for tools a binary classification. Complexity is a regression: a continuous score between 0.01 and 1. The judge annotates in tiers converted to anchors (0.01, 0.25, 0.50, 0.75 and 1). I preferred a score because the tiers are ordered: taking a trivial prompt for a low one is a small error and taking it for an expert one is a large error. A score carries this order and the loss penalizes large gaps more. The even spacing of the anchors is a convention I chose: nothing says that low is as far from medium as high is from expert. The score also lets each deployment place its own thresholds without retraining.

What remains is what the model reads. S1D1 reads a single message with no history and no system prompt. It was trained on prompts that can be understood without context. That is also what tantive or even LiteLLM pass to it: only the user's last message.

## 2. Learning what?

The judge receives a rubric as its system prompt and one prompt at a time. It returns a JSON object with three fields. For "What is the latest stable version of Terraform?" the rubric expects:

```json
{ "complexity": "trivial", "task": "information_seeking", "needs_tools": true }
```

The question asks for a known fact and that fact changes with every release: the tier is trivial and the need for tools is real.

The rubric defines the five complexity tiers, the 19 tasks and what counts as a need for tools. Here are the tiers with a prompt annotated by the judge.

| Tier    | Anchor | What the request demands                                                                                    | Example                                                                                                                                  |
| ------- | ------ | ----------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| trivial | 0.01   | No particular knowledge, a single explicit instruction                                                      | When did the first moon landing occur?                                                                                                   |
| low     | 0.25   | Common knowledge or a basic skill, a few explicit instructions with no hidden constraint                    | How does a central vacuum system work in a home?                                                                                         |
| medium  | 0.50   | Domain knowledge, several constraints to hold together or a provided text of medium size to understand      | Explain the structure and function of vectors in genetic engineering.                                                                    |
| high    | 0.75   | Specialized, professional-level knowledge, many interacting constraints or a long or dense provided context | Develop a Haskell-powered API that provides real-time streaming data and integrates with a database.                                     |
| expert  | 1.00   | Rare specialist or research knowledge, requirements that only a domain expert can verify                    | Design a Byzantine-fault-tolerant consensus protocol that works with fewer than 3f+1 nodes using trusted hardware, and argue its safety. |

The first four examples come from the test set. The expert example was written for the rubric.

This rubric is the specification of S1D1: the model learns what the judge understands of it. It went through eight versions. Three questions decided its shape.

### Does complexity depend on the model that answers?

My first rubric defined a tier by the model able to answer: trivial for what a small model gets right, expert for what often defeats the best ones. Take a coding request out of reach of a small model today. If its next generation gets it right, the label becomes wrong and the corpus has to be annotated again. Every change in the catalog would have required retraining.

The judge now describes what the request demands: the knowledge, the constraints to hold together, the provided context to understand. The rubric tells it so in one sentence: "Describe the demand itself, not which model could meet it." Choosing the model that has these capabilities is the job of the routing policy.

### Should reasoning be predicted separately?

Summarizing a forty-page technical report takes a lot of knowledge and few steps. A logic puzzle takes the opposite. I wanted to annotate these two dimensions: "complexity" for the knowledge, "reflection" for the intermediate work before the answer. The second would have served to set the thinking budget of the chosen LLM.

I first checked that the distinction could be annotated. On 71 prompts Claude Opus gave the same tier to both dimensions in 72% of cases. I then asked the judge a shorter question: does this prompt require less, as much or more reflection than its complexity suggests? Seven configurations of open-weight judges answered "as much" in 78 to 95% of cases. The most sensitive one found 5 of Opus's 20 gaps and flagged 10 others.

No judge reproduced the distinction faithfully enough to produce training data. I removed this prediction for lack of reliable supervision. This experiment measures the ability of the judges to annotate the gap. Whether complexity and reasoning are two distinct dimensions remains an open question.

### What to do when information is missing?

"Optimize my SQL query, it is too slow." The query is not attached. It may be a matter of removing a useless join or of rethinking the indexing of a table with several billion rows.

I started by annotating two scopes: the overall goal and the next step. Here the step is to ask for the query, a simple action, while the goal may be hard. On 38 real prompts annotated by Opus the two scopes differed only once. I removed them.

The judge can then return null instead of a tier. The rubric specifies: "Unknown is not medium, and unknown is not low." Giving these prompts a tier added groundless supervision that I initially found hard to identify. Between 1 and 1.5% of annotated prompts are concerned, depending on the wave. They stay in the corpus with their task and their need for tools: the SQL request is indeed code. Their complexity leaves the loss computation (section 6).

The final rubric keeps three predictions: the ones S1D1 needs and that I knew how to get annotated.

## 3. Producing the supervision

The judge is google/gemma-4-31B-it served by vLLM 0.31.0 on an H200 GPU rented by the hour on Hugging Face Jobs. The model at full precision fits on a single one of these cards at $5 an hour. The bench projected eight hours for 140,000 prompts against nearly three days on my Mac with a less faithful local judge. It receives the rubric and the prompt alone. It reasons within a budget of 512 thinking tokens then returns its JSON at temperature 0. This setting makes it pick the most likely token every time: the same prompt almost always receives the same label. Reasoning before answering brings its labels closer to the reference. The cap bounds the cost of each call and cuts off reasoning that goes in circles. A strict JSON schema constrains the output and each response is validated again on the client side. This setup is a knowledge distillation: an LLM of 31 billion parameters is the teacher and our mmBERT encoder of 307 million parameters the student. The rubric tells the teacher what to judge and the student only receives the labels.

### Which judge to choose?

I had no ground truth to tell judges apart. I put together a bench of 85 prompts annotated by Claude Opus: real prompts, pairs built to vary a single factor and three invalid inputs. Opus serves there as a point of comparison: its labels remain debatable.

Four open-weight models went through this bench in seven configurations, with and without thinking. Gemma 4 with thinking comes first or tied on every field. Qwen3.8 follows it 12 points behind on the task. DeepSeek does as well with thinking but it needs four GPUs, costs 2.3 times more and loops on 0.9% of real prompts. Gemma 4 fits on a single H200. Its weights are public: anyone can replay the annotation. Thinking brings it 12 points of agreement on complexity. Doubling its budget to 1,024 tokens moves no score and costs 18% more. With the final rubric this judge gives the same tier as Opus for 76% of prompts, the same task for 88% and the same need for tools for 96%.

### Does the judge follow my rubric?

Agreement with Opus compares two models with each other. I read, corrected and validated several hundred annotated prompts myself. I found the exercise hard. A human judges complexity and reflection by instinct. Thinking through what they mean for a model takes an effort at every prompt. The judge reserves trivial for fewer prompts than I do. The boundary between trivial and low will come back in the model's errors (section 7).

### Does the judge repeat itself?

At temperature 0 about 3.4% of prompts change at least one label between two passes. vLLM groups concurrent requests into batches whose composition varies from one pass to the next. S1D1 learns labels of which a small share moves by itself. This noise enters the supervision and counts in the reading of the results. Agreement between two passes of the judge serves as a point of comparison: a student that learns the majority behavior of its teacher can exceed it.

### Annotating 115,000 prompts

The job sends 256 simultaneous requests and the bench measured 18,200 calls per hour. It pushes its labels to a private repository on Hugging Face every five minutes. Running the same command again is enough to resume after an interruption: prompts already annotated are skipped. The model revision is pinned and the job checks the fingerprint of the rubric before the first call. The compute cost about $45 including tests, or $0.39 per 1,000 annotations.

## 4. Building the corpus

The corpus holds 115,000 annotated prompts drawn from six public datasets.

| Source        | Nature                                 | Prompts |
| ------------- | -------------------------------------- | ------- |
| WildChat      | Real conversations with ChatGPT        | 30,000  |
| lmsys-chat-1m | Real conversations with 25 LLMs        | 25,000  |
| UltraChat     | Synthetic dialogues                    | 20,000  |
| Aya           | Multilingual prompts written by humans | 18,000  |
| Magpie        | Synthetic instructions                 | 15,000  |
| OASST2        | Conversations written by volunteers    | 7,000   |

After splitting, 98,033 training prompts in 138 languages remain, with 4,914 for validation and 10,000 for test.

### How to draw the prompts?

Each source is cut into cells: a language and one of five length tiers, from fewer than 16 tokens to more than 1,024. Each cell has a target and bounds. English in lmsys-chat-1m is set to 65% and each Aya language receives between 100 and 500 prompts. Within a cell the prompts are sorted by the SHA-256 hash of their key: the draw replays identically without a random seed. The 10,000 test prompts are set aside first.

### Is a representative corpus enough?

The first wave of 29,900 prompts followed this plan. Once annotated it contained 2.9% of high, three expert and five tasks under 1.5%. A corpus faithful to real usage mostly shows simple requests. The model would have seen too few hard cases to learn to recognize them.

For the second wave I had 300,000 prompts pre-sorted by the same judge without thinking, an $11 pass. This pre-sort spots the high and expert candidates and the rare tasks. Each selected prompt is then annotated with the full configuration: the pre-sort labels never enter training. With both waves the share of high goes from 2.9 to 6.8% and the expert prompts from 3 to 81.

### Is the test leak-proof?

The sources contain copies: the same template filled a hundred times, a question asked again with one word changed. I compared each prompt of both waves to those of the test with MinHash on five-character sequences. I discarded the 2,053 prompts too close to a test prompt, with a Jaccard similarity of at least 0.8. The remaining near-duplicates go together into training or into validation.

This rule lets through templates whose body varies. I spotted 22 families present on both sides, or 300 prompts of the test. I kept them and each test metric is reported twice: on the 10,000 prompts and on the 9,700 outside families.

## 5. Choosing the architecture

S1D1 starts from [mmBERT-base](https://huggingface.co/jhu-clsp/mmBERT-base): a ModernBERT encoder with 22 layers and 307 million parameters under the MIT license. It accepts 8,192 tokens and its card declares 1,833 languages. It loads with the standard classification class of Transformers without custom code.

### Which constraints?

I had set four criteria before looking at models: fewer than a billion parameters, a permissive license, a standard Transformers type and coverage of the languages of the corpus. The license ruled out the most candidates: Gemma 3, Llama 3.2, LFM2 or Jina v3 set conditions to pass on to any derived model. Languages ruled out the classic encoders: XLM-RoBERTa stops at 512 tokens and lacks nine Aya languages, EuroBERT covers fifteen. That left mmBERT and two small Qwen decoders.

### Encoder or decoder?

A decoder reads the prompt from left to right and an encoder reads it whole in both directions. The only controlled comparison I found, [Ettin](https://arxiv.org/abs/2507.11412), trains encoder and decoder pairs on the same data. On the MNLI classification task an encoder of 150 million parameters beats a decoder of 400 million there. The published routers I noted that read only the prompt also use encoders of 100 to 400 million parameters. Finally, mmBERT-base takes about four times less compute per training step than Qwen3-0.6B.

### Start again from an already specialized encoder?

[Laya](https://huggingface.co/convaiinnovations/laya-multilingual) is a decision model built on mmBERT-base: its encoder has already been fine-tuned for decisions of this kind. I compared the two starting points on a pilot of 30,000 prompts and two epochs. mmBERT-base finishes ahead on every metric, by 1 to 2 points of accuracy and F1. The gap is small and measured on a single seed: what I take from it is that the original model does at least as well. It also avoids a weight conversion.

## 6. Training three predictions

```mermaid
flowchart TD
  accTitle: From the prompt to the three predictions of S1D1
  P["Prompt, 1,024 tokens at most"] --> E["mmBERT-base, 22 layers"]
  E --> M["Mean pooling"]
  M --> H["One head, 21 outputs"]
  H --> C["Output 0: complexity"]
  H --> T["Outputs 1 to 19: task"]
  H --> O["Output 20: need for tools"]
```

The model is an mmBERT-base followed by a single head with 21 outputs. Output 0 is a number: the complexity. Outputs 1 to 19 are the logits of the 19 tasks and output 20 the logit of the need for tools. One forward pass gives the three predictions.

### How to add up three objectives?

Each prediction has its loss (i.e. the number that measures the gap between the prediction and the label and that training tries to reduce): a mean squared error (MSE) for complexity, a cross-entropy for the task, a binary cross-entropy for the need for tools. The targets are the judge's labels. The total loss is the sum of the three. After each batch the gradient indicates which way to move each weight to bring it down. The predictions farthest from the label weigh the most in it.

![Three-dimensional loss surface with two basins and two peaks, colored from blue to red. Two gradient descents start from two nearby points on a slope and each ends in a different basin.](../fr/fabriquer-un-modele-de-decision/gradient-descent-3d.png "Two gradient descents on the same surface: each step follows the slope and the starting point decides which minimum is reached")

$$
\mathcal{L} = \underbrace{\frac{1}{|N|}\sum_{i \in N}\left(\hat{y}_i - \frac{s_i - 0.5}{0.25}\right)^2}_{\text{complexity}} + \underbrace{\mathrm{CE}(\hat{t}, t)}_{\text{task}} + \underbrace{\mathrm{BCE}(\hat{o}, o)}_{\text{need for tools}}
$$

The formula reads term by term. Each one is computed on a batch of 32 prompts.

**The complexity term**

It measures by how many tiers the model is wrong on each prompt. The gap is squared then averaged: this is an MSE (mean squared error). An error of two tiers costs four times more there than an error of one tier.

$$
\mathcal{L}_{\text{complexity}} = \frac{1}{|N|}\sum_{i \in N}\left(\hat{y}_i - \frac{s_i - 0.5}{0.25}\right)^2
$$

For each prompt $i$ of the set $N$, $\hat{y}_i$ is output 0 of the model and $s_i$ the judge's score. The target is $(s_i - 0.5) / 0.25$. The difference is squared, summed over $N$ then divided by $|N|$, the number of prompts in $N$. $N$ denotes the prompts whose complexity is known: those the judge returned as null leave this term and count in the other two.

**The task term**

The model spreads 100% of confidence across the 19 tasks. If it puts everything on the right one the penalty is zero. It is 0.7 at 50% confidence and 4.6 at 1%.

$$
\mathcal{L}_{\text{task}} = \mathrm{CE}(\hat{t}, t) = -\log p(t) \qquad p(k) = \frac{e^{\hat{t}_k}}{\sum_{j=1}^{19} e^{\hat{t}_j}}
$$

A softmax function turns the 19 logits $\hat{t}$ into 19 probabilities that sum to 1. The penalty is the negative logarithm of $p(t)$, the probability given to the task $t$ chosen by the judge.

**The need-for-tools term**

The model gives a single probability, the one that the prompt requires tools. The penalty follows the same rule as for the task with two possible answers instead of 19.

$$
\mathcal{L}_{\text{tools}} = \mathrm{BCE}(\hat{o}, o) = -\left[o \log p + (1 - o)\log(1 - p)\right] \qquad p = \frac{1}{1 + e^{-\hat{o}}}
$$

A sigmoid function turns the logit $\hat{o}$ into a probability $p$ between 0 and 1. $o$ is 1 if the judge answered yes and 0 otherwise: only one of the two logarithms counts for each prompt.

A sum without coefficients assumes terms of the same order of magnitude. With a score between 0 and 1 the MSE would be tiny next to the two cross-entropies and complexity would weigh little in the gradient. I express the target in tier units: low is −1, medium 0, high 1 and expert 2. The MSE then sits between 0.3 and 0.5 while the cross-entropies range from 0.5 to 1.5. I did not look for a better balance. At the output the score is converted back by 0.5 + 0.25 × output then clipped between 0.01 and 1.

### Should oversampling be corrected?

The second wave inflated the share of hard cases. Each row of the corpus carries a weight that brings the whole back to its natural distribution. A high prompt weighs 0.42 there and a low prompt 1.07. Multiplying the loss of each prompt by its weight amounts to training on the proportions of the first wave, those of real usage. I tested this weight on the pilot of 30,000 prompts. Complexity and task move by less than 0.01. The model finds 162 high out of 311 instead of 197 and the F1 of the need for tools drops from 0.616 to 0.594. I trained without weights. They remain in the dataset.

### Which protocol?

- Full fine-tuning without LoRA, AdamW, weight decay of 0.01, batch of 32, fp32.
- Learning rate of 3e-5, the middle of the usual range for these encoders. I tried no other.
- Linear warmup over 5% of the steps then linear decay, gradient clipping at 1.0, seed 42 (FTW), 1,024 tokens at most per prompt.
- Three epochs over the 98,033 prompts. The published model is the one from the end of the run: no checkpoint was selected on validation.
- The test was evaluated only once at the end of the run. It served no choice.

Training took 3 h 02 on my Mac, an M4 Max with PyTorch MPS, for 7.46 GB of memory.

## 7. What the model learned, and so did I!

The test holds 10,000 prompts the model has never seen. Each prediction is compared there to the judge's label.

| Prediction     | Measure  | Full test | Outside template families | Bounds    | Best    |
| -------------- | -------- | --------- | ------------------------- | --------- | ------- |
| Complexity     | MAE      | 0.070     | 0.071                     | 0 to 0.99 | Lowest  |
| Complexity     | QWK      | 0.710     | 0.694                     | −1 to 1   | Highest |
| Task           | Accuracy | 0.858     | 0.855                     | 0 to 1    | Highest |
| Task           | Macro F1 | 0.761     | 0.760                     | 0 to 1    | Highest |
| Need for tools | F1       | 0.647     | 0.621                     | 0 to 1    | Highest |
| Need for tools | AUROC    | 0.954     | 0.949                     | 0 to 1    | Highest |

The "Outside template families" column redoes the computation on 9,700 prompts. It removes the 300 test prompts built on a template that training also contains (section 4): the model may have recognized a phrasing it had already seen. It serves as a control: if the two columns are close the score owes almost nothing to these easier prompts.

- **MAE** (mean absolute error): the average gap between the predicted score and the judge's. Here 0.070 for 0.25 between two tiers.
- **QWK** (quadratic weighted kappa): agreement on the tiers beyond chance. It penalizes distant errors more and 1 is perfect agreement.
- **Accuracy**: the share of prompts whose predicted task is the judge's.
- **F1**: a single number for precision (the share of predictions that are right) and recall (the share of cases found). It is their harmonic mean: it stays low as soon as one of the two is. A model that always answered yes would have perfect recall and a mediocre F1.
- **Macro F1**: the average of the F1 of each task regardless of their frequency.
- **AUROC** (area under the receiver operating characteristic curve): the probability that a prompt requiring tools receives a higher score than a prompt that does not. The ROC curve plots, for each possible threshold, the share of true yeses found against the share of noes taken for yeses. The area under this curve is 0.5 for a random draw and 1 for a perfect ranking: it judges the model without depending on the chosen threshold.

### Where is it wrong on complexity?

| Judge \ Model  | trivial | low       | medium    | high    | expert |
| -------------- | ------- | --------- | --------- | ------- | ------ |
| trivial (718)  | **395** | 312       | 11        | 0       | 0      |
| low (6,450)    | 115     | **5,804** | 528       | 2       | 1      |
| medium (2,506) | 5       | 744       | **1,674** | 83      | 0      |
| high (217)     | 0       | 9         | 68        | **140** | 0      |
| expert (3)     | 0       | 1         | 1         | 1       | **0**  |

The model gives the judge's tier for 81% of prompts. Out of 1,881 errors only 30 exceed one tier. It finds 90% of the low, 67% of the medium and 65% of the high.

The most fragile boundary separates trivial from low: 312 trivial out of 718 are classified low. It is also the one where the judge and I diverged (section 3). Here the student inherits a boundary that its teacher, and I myself, draw poorly.

The model finds none of the three expert prompts of the test. With 81 examples out of 105,000 this tier is very thinly represented: that is the most likely explanation. Three prompts are not enough to measure it.

A member of the Hugging Face community had pointed it out in a comment on [the article where I presented its benchmark](https://huggingface.co/blog/scombat/measuring-a-prompt-complexity-router-against-local). I answered that I was precisely looking for real cases to gather enough expert annotations and retrain the model. That is the purpose of [s1d1-alliance](https://github.com/scombat/s1d1-alliance), the community instance of the model open at [s1d1.qoo.gy](https://s1d1.qoo.gy): it is free and in exchange keeps the prompts it receives. They are anonymized before being stored. All the infrastructure that runs it is published in its repository and its GitHub Actions pipelines are openly accessible.

### And on the task?

Five tasks reach an F1 of 0.90 or more: information_seeking, writing, coding_debugging, math, translation. The rare tasks stay low despite the second wave: 0.56 for data_analysis with 28 test prompts and 0.38 for action_execution with 18. At these counts one prompt more or less moves the score by several points.

This list of 19 tasks depends on the corpus: it describes what six sets of public conversations contain. I did not refine it further. A retraining corpus drawn from real usage will carry more precise tasks. Anyone building their own decision model has every reason to define theirs from the requests they really receive (section 9).

### And on the need for tools?

The test contains 405 prompts that require tools, or 4%. The fp16 export of the model flags 360 of which 247 rightly: a precision of 0.69 and a recall of 0.61. The AUROC of 0.954 shows that it ranks them well above the others. The more modest F1 comes from the 0.5 threshold that I did not calibrate: a deployment can tune it according to what a tool loaded for nothing costs it.

### And outside English?

60% of the test is written in a language other than English. On these 6,027 prompts the MAE is 0.068 against 0.073 in English and task accuracy 0.851 against 0.869. The drop is on the need for tools: an F1 of 0.604 against 0.695. Per language the counts are around 100 prompts and the uncertainty on an accuracy reaches 7 to 9 points there. I do not rank the languages against each other.

### What are these numbers worth?

The right-hand column removes the 300 prompts of the template families (section 4). QWK loses 0.016 and the F1 of the need for tools 0.026: part of the score came from templates already seen. The other measures barely move.

All these measures compare the model to its judge. They say whether it reproduces the judgment of this teacher. They do not yet say whether it learned the rubric itself or its judge's reading of it: that is the question of the next episode.

## 8. Shrinking the model

S1D1 exists in four sizes. The three smallest are students of the full model.

| Variant | What it is                                                    | Parameters | Weights in fp16 | QWK (test) | Task accuracy (test) |
| ------- | ------------------------------------------------------------- | ---------- | --------------- | ---------- | -------------------- |
| full    | mmBERT-base, 22 layers, vocabulary of 256,000 tokens          | 307 M      | 649 MB          | 0.710      | 0.858                |
| compact | the same with a vocabulary of 32,000 tokens                   | 136 M      | 308 MB          | 0.671      | 0.833                |
| small   | mmBERT-small, 22 narrower layers, vocabulary of 32,000 tokens | 55 M       | 146 MB          | 0.651      | 0.824                |
| tiny    | mmBERT-small cut to 6 layers, vocabulary of 32,000 tokens     | 24 M       | 85 MB           | 0.573      | 0.761                |

For both measures higher is better. Each variant is published in four formats: PyTorch fp16, GGUF f16, MLX 8-bit and ONNX int8.

The comparisons that follow are measured on a validation set reduced to four of the six sources, or 3,130 prompts. The full model gets a QWK of 0.779 on it.

### Where are the parameters?

Of the 307 million parameters of mmBERT-base nearly two thirds serve the vocabulary: one row of numbers per token for 256,000 tokens. The 22 layers that read the prompt account for 110 million. So the first lever is the vocabulary.

I kept the 32,000 most frequent tokens of the corpus. They cover 90.9% of the tokens encountered: the rest is the long tail of rare languages. Without retraining the validation QWK falls from 0.779 to 0.727. The loss already seems acceptable to me for a model more than twice as light. A single epoch of distillation brings it back to 0.760: that is the compact variant.

### What does distilling mean here?

In section 3 the student only received the judge's labels. Here the teacher is the full model and I have its logits (the raw scores it gives to each answer before deciding). The student then learns two things in equal parts: the judge's label and the full distribution of the teacher's scores. This distribution carries more information than a label alone: it also says which answers the teacher considered almost right. This is knowledge distillation in its original sense, that of [Hinton and his coauthors in 2015](https://arxiv.org/abs/1503.02531).

It helped the variants carved out of the full model. On mmBERT-small it changed almost nothing: a validation QWK of 0.754 with distillation against 0.755 with labels alone.

### Fewer layers or narrower layers?

I tried both. The full model cut to 11 layers keeps 90 million parameters and gets a validation QWK of 0.719. mmBERT-small keeps the 22 layers while halving their width: 55 million parameters and 0.754. Depth matters more than width here. I kept mmBERT-small for the small variant.

Below 6 layers quality plateaus: 4 or 6 layers give the same result. The tiny variant stops at 6.

### How far to compress the weights?

Quantization stores each weight on fewer bits. In 8-bit the full model goes from 649 to 362 MB and returns the same routing decision as the original for 99.2% of validation prompts. In 4-bit it goes down to 208 MB but this share falls to 89%: I discarded this format.

### Which one to choose?

The small variant is the best trade-off: it goes from 307 to 55 million parameters for 0.059 less test QWK. I trained it with three seeds: its test QWK is 0.649 ± 0.002. It is the one I deploy most often, including on Azure machines without a GPU when the need arises. The tiny variant loses more and is only justified if every megabyte counts. The latencies of each variant are measured in a later episode.

## 9. Building your own

The method fits in six steps. Here is what each one cost me.

| Step             | What it produces                               | What it cost me                             |
| ---------------- | ---------------------------------------------- | ------------------------------------------- |
| Write the rubric | The decisions to predict and their definitions | Several rewrites and a bench of 85 prompts  |
| Choose the judge | An LLM that applies the rubric                 | Seven configurations compared on this bench |
| Annotate         | 115,000 prompts with their labels              | About $45 of GPU                            |
| Split            | A leak-proof test of 10,000 prompts            | A leak filter                               |
| Train            | The full model                                 | 3 h on a Mac                                |
| Shrink           | Three lighter variants                         | A few more hours                            |

Compute weighs little in this total. The time went to the rubric, the bench and the review of the labels.

### What to reuse as is?

The setup can be reused: an open-weight judge constrained by a JSON schema, a multilingual encoder, a head with several outputs and a loss that adds them up. The [published model](https://huggingface.co/scombat/s1d1-router) can serve as a starting point or as a teacher for a smaller student.

### What to redo for yourself?

- **The decisions.** Mine are complexity, task and need for tools. Another use will call for others: a language, a confidentiality level, a business domain.
- **The tasks.** My 19 tasks describe public conversations (section 7). A list drawn from your own requests will be shorter and more useful.
- **The corpus.** Real prompts from your own usage are worth more than my six sources. Oversampling of rare cases has to be planned from the start (section 4). I have been keeping the prompts of my daily work for months. I intend to annotate them by hand and reserve them for retraining S1D1.
- **The bench.** My bench of 85 carefully annotated prompts was enough to tell my judges apart. I advise writing your own before choosing the judge.
- **The review.** Reading a few hundred labels yourself shows where the rubric is vague. That is where I learned the most about mine.

### What this model does not say yet

S1D1 reproduces the judgment of its teacher at 81% on complexity and at 86% on the task. Did it learn the rubric or the way Gemma 4 interprets it? Answering takes a reference built apart from the training corpus and other approaches to compare it with. That is the subject of the next episode.
