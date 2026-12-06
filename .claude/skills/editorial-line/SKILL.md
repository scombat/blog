---
name: editorial-line
description: Editorial line of stevecombat.fr (audience, tone, technical standard, discretion, house style, vocabulary). Use when writing, reviewing, translating or giving advice on a piece of the blog, or when Steve asks how something should be said on the blog.
---

# Editorial line

The blog is Steve Combat's professional showcase: a DevSecOps architect (cloud, security,
applied AI) writing for his peers. Its reputation rides on every piece. This is the line
Steve chose; it does not change without him.

## Audience

Two readers at once:

- **Technical peers**: the body is written for them, with the depth of an engineer who has
  done the work.
- **A decision maker** who reads only the opening: the `description` and the first
  paragraph say the subject, the conclusion and who it serves.

Any technical subject that interests Steve, with no imposed theme. Long subjects become a
dossier: a thread that links pieces of every format.

## Tone

- The text says **"on"** or **"nous"**. Never **"tu"** to the reader (a blocking house rule).
  **"vous"** only when it cannot be avoided, and rarely.
- **"je"** is free: Steve speaks in his own name when he wants to.
- No sales pitch, no CV, no filler, no promotional words. The blog is a door to Steve's
  work, not an advertisement.
- The piece never says it was written with an AI: the site carries one global mention in
  its footer.

## Technical standard

Best effort towards a complete base, none of it imposed by the schema:

- sources for every verifiable claim, primary sources first;
- the versions of the tools named;
- code that is reproducible and tested, with a link to the complete code when there is one;
- a validity date when the subject ages fast.

When a claim cannot be checked, say so: never present the unverified as verified.

## Discretion

No subject is excluded, but some data stays out: names of clients or employers, internal
hosts, IP addresses, identifiers, tokens, screenshots that show data. There is no automatic
control: flag each case to Steve and let him decide. Never settle it alone.

## House style (French prose)

Checked by `pnpm check:style` (Vale, `packages/writing`); code, URLs and math are never
read. Five rules block, eleven warn:

| Blocks                                                                        | Warns                                                                      |
| ----------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| "tu" to the reader                                                            | "vous" without need                                                        |
| product case ("Github", "terraform", "MacOS")                                 | a variant the glossary rejects                                             |
| filler ("il est important de noter que", "plongeons dans", "n'hésitez pas à") | promotional words ("révolutionnaire", "incontournable", "ultime")          |
| non-descriptive link text ("ici", "ce lien")                                  | words that minimize difficulty ("simplement", "il suffit de")              |
| a word typed twice                                                            | vague time ("récemment", "actuellement": give a date or a version)         |
|                                                                               | sentences over 35 words; straight quotes; a missing space before `; : ! ?` |
|                                                                               | unaccented capitals ("Etat"); "10ms" or "5GB" for "10 ms", "5 Go"          |
|                                                                               | more than two em dashes in a paragraph                                     |

A legitimate exception (a quotation that says "tu") is wrapped in
`<!-- vale House.Tutoiement = NO -->` ... `<!-- vale House.Tutoiement = YES -->`, never
by weakening the rule. Typography: write normal spaces before `; : ! ?` and inside `« »`; the
site sets the non-breaking spaces at build time.

Heading structure is a warning of `pnpm check:content`: the body starts at `##` (the title is
the `h1`), no skipped level, no final period.

## Vocabulary

The editorial glossary, `packages/glossary/data/*.yaml`, is the single source: which term is
written in French, which English term is kept, how a product is spelled, which English tag
matches a French tag. Read the relevant file before choosing a term; the notes inside the
data explain French usage. A term that keeps coming back in corrections becomes a glossary
entry, through a PR approved by Steve.

## English

The English version follows the same line in American English, with the product case and
the glossary. No other English style rule yet: they will come after the pilot piece, through
a PR.
